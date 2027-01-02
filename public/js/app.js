// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// EXPENSE MANAGER â€” Main Application Logic
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

let currentTab = 'dashboard';
let _userRole = 'user';
let _accessiblePages = ['dashboard', 'expenses'];
let _aiLookupAccessModes = { mode: 'none', offline: false, online: false };
let _liveSplitAccess = { delete_friend: false, nudge: { enabled: false, limit: 0, period: 'day', used: 0, remaining: 0, unlimited: false, can_use: false, is_admin: false } };
window._liveSplitAccess = _liveSplitAccess;
let _currentUserId = null;
let _currentUser = null;
let dashFilters = { year: new Date().getFullYear() };
let expFilters = { year: new Date().getFullYear(), month: new Date().getMonth(), search: '', spendType: 'all', sortField: 'date', sortDir: 'desc', page: 1, pageSize: 50 };
let _expenseCache = [];
let _expenseIncomeHistoryCache = [];
let _expenseIncomeHistoryCacheUserId = null;
let _expenseCategories = [];
let _expenseCategoryLibrary = [];
let _activeExpenseForm = null;
let _editingExpCcTxnId = null;
let _editingExpCcLink = null;
let _expenseVoiceRecorder = null;
let _expenseVoiceStream = null;
let _expenseVoiceChunks = [];
let _expenseVoiceBusy = false;
let _expenseVoiceContext = 'expense';
let _expenseVoiceBatch = [];
let _expenseVoiceIgnoreNextResult = false;
let _expenseCategoryHideTimer = null;
let _expenseCategoryPickerState = { open: false, manage: false, category: '', subcategory: '', expanded: null, editor: null, standalone: false };
let _expenseCategoryManagerScrollTop = 0;
let _expenseScanDraft = null;
let _expenseScanSaving = false;
let _expenseScanCommonBankId = '';

const EXPENSE_CATEGORY_ACTION_ICONS = {
  edit: '&#9998;',
  delete: '&#128465;',
  addSub: '&#65291;',
  expand: '&#8595;',
  collapse: '&#8593;',
};

const EXPENSE_PAGE_PREFERENCES_STORAGE_KEY = 'expense_page_preferences_v1';

function readExpensePagePreferences() {
  try {
    return JSON.parse(localStorage.getItem(EXPENSE_PAGE_PREFERENCES_STORAGE_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

function writeExpensePagePreferences(value) {
  localStorage.setItem(EXPENSE_PAGE_PREFERENCES_STORAGE_KEY, JSON.stringify(value || {}));
}

function getExpensePagePreferenceUserKey() {
  return String(_currentUserId || _currentUser?.id || 'guest');
}

function getShowExpensePageIncomeHistoryPreference() {
  const all = readExpensePagePreferences();
  return !!all?.[getExpensePagePreferenceUserKey()]?.showExpensePageIncomeHistory;
}

function setShowExpensePageIncomeHistoryPreference(value) {
  const all = readExpensePagePreferences();
  all[getExpensePagePreferenceUserKey()] = {
    ...(all?.[getExpensePagePreferenceUserKey()] || {}),
    showExpensePageIncomeHistory: !!value,
  };
  writeExpensePagePreferences(all);
}

function bankHistoryDateOnly(value) {
  const raw = String(value || '').trim();
  const ymd = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymd) return ymd[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isIncomeHistoryEntry(entry) {
  const type = String(entry?.entry_type || '').trim().toLowerCase();
  const direction = String(entry?.direction || '').trim().toLowerCase();
  const amount = Number(entry?.amount || 0);
  if (!(amount > 0)) return false;
  if (direction && direction !== 'credit') return false;
  if (type === 'transfer_in' || type === 'transfer_out' || type === 'fund_removed') return false;
  return type === 'fund_added' || type === 'opening_balance' || type === 'balance_set';
}

async function ensureExpenseIncomeHistoryLoaded(force = false) {
  const userKey = getExpensePagePreferenceUserKey();
  if (!force && _expenseIncomeHistoryCacheUserId === userKey && Array.isArray(_expenseIncomeHistoryCache)) {
    return _expenseIncomeHistoryCache;
  }
  if (!_bankAccounts.length) {
    _expenseIncomeHistoryCache = [];
    _expenseIncomeHistoryCacheUserId = userKey;
    return _expenseIncomeHistoryCache;
  }
  const historyResults = await Promise.all(
    _bankAccounts.map((bank) =>
      api(`/api/banks/${Number(bank.id)}/history`)
        .then((result) => [bank, Array.isArray(result?.history) ? result.history : []])
        .catch(() => [bank, []])
    )
  );
  _expenseIncomeHistoryCache = historyResults
    .flatMap(([bank, rows]) =>
      rows
        .filter((entry) => isIncomeHistoryEntry(entry))
        .map((entry) => ({
          id: `income-${bank.id}-${entry.id || entry.created_at || Math.random()}`,
          item_name: String(entry?.note || '').trim() || 'Income Added',
          amount: Number(entry?.amount || 0),
          purchase_date: bankHistoryDateOnly(entry?.transaction_date || entry?.created_at) || todayStr(),
          is_extra: false,
          is_income_history: true,
          bank_account_id: Number(bank?.id || 0) || null,
          bank_name: bank?.bank_name || '',
          account_name: bank?.account_name || '',
          created_at: entry?.created_at || '',
        }))
    )
    .filter((item) => Number(item.amount) > 0);
  _expenseIncomeHistoryCacheUserId = userKey;
  return _expenseIncomeHistoryCache;
}
let _expenseScanCommonDate = '';
let _expenseScanCommonChargeMode = 'none';
let _expenseScanCommonCardId = '';
let _expenseScanCommonCardDiscount = 0;
let _notificationUnread = 0;
let _notificationPreferences = { push_enabled: true };
let _notificationPrefsLoading = false;
let _approvalBadgeCounts = { societies: 0, tenants: 0, total: 0 };
let _approvalBadgeLoadedAt = 0;
let _approvalBadgeLoadingPromise = null;
let _appUpdateStatus = null;
let _tenantsScriptPromise = null;

function cleanMojibakeText(value) {
  const raw = String(value ?? '');
  if (!raw) return '';
  return raw
    .replace(/Ã¢â‚¬â€|â€”|â€"/g, '-')
    .replace(/Ã¢â‚¬Â¢|Â·|â€¢/g, '|')
    .replace(/Ã¢Ë†Å¾|âˆž/g, '')
    .replace(/Ã¢â‚¬Ëœ|Ã¢â‚¬â„¢|â€™/g, "'")
    .replace(/Ã¢â‚¬Å“|Ã¢â‚¬Â|â€œ|â€�/g, '"')
    .replace(/Â/g, '')
    .trim();
}

function toJsArg(value) {
  return JSON.stringify(String(value ?? ''));
}

async function loadExpenseCategories() {
  const data = await api('/api/expenses/categories');
  _expenseCategories = (data?.categories || []).filter(Boolean);
  _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
  return _expenseCategories;
}

function expenseCategoryDisplayText(category, subcategory = '') {
  const cat = String(category || '').trim();
  const sub = String(subcategory || '').trim();
  if (cat && sub) return `${cat} / ${sub}`;
  return cat || sub || '';
}

function expenseSourceLabel(entry) {
  if (!entry || typeof entry !== 'object') return '';
  if (entry.card_label) return cleanMojibakeText(`Credit Card: ${entry.card_label}`);
  if (entry.bank_label) return cleanMojibakeText(`Bank: ${entry.bank_label}`);
  const cardId = Number(entry.card_id || 0);
  if (cardId > 0) {
    const card = (_ccCards || []).find((item) => Number(item?.id || 0) === cardId);
    const label =
      (entry.card_name
        ? `${entry.card_name}${entry.card_bank_name ? ` (${entry.card_bank_name}${entry.card_last4 ? ` **${entry.card_last4}` : ''})` : entry.card_last4 ? ` (**${entry.card_last4})` : ''}`
        : '') ||
      (card
        ? `${card.card_name || 'Card'}${card.bank_name ? ` (${card.bank_name}${card.last4 ? ` **${card.last4}` : ''})` : card.last4 ? ` (**${card.last4})` : ''}`
        : '');
    return label ? `Credit Card: ${cleanMojibakeText(label)}` : 'Credit Card';
  }
  const bankId = Number(entry.bank_account_id || 0);
  if (bankId > 0) {
    const bank = (_bankAccounts || []).find((item) => Number(item?.id || 0) === bankId);
    const label =
      (entry.bank_name
        ? `${entry.bank_name}${entry.account_name ? ` - ${entry.account_name}` : ''}`
        : '') ||
      (bank
        ? `${bank.bank_name || 'Bank'}${bank.account_name ? ` - ${bank.account_name}` : ''}`
        : '');
    return label ? `Bank: ${cleanMojibakeText(label)}` : 'Bank';
  }
  return '';
}

function societyAttachmentIsPdf(path = '', name = '') {
  const target = `${String(path || '').trim()} ${String(name || '').trim()}`.toLowerCase();
  return /\.pdf(?:$|[?#\s])/i.test(target) || target.includes('application/pdf');
}

function societyAttachmentExtension(path = '', name = '') {
  const source = String(name || path || '').trim();
  const match = source.match(/\.([a-z0-9]{2,8})(?:$|[?#])/i);
  return (match?.[1] || '').toUpperCase() || 'FILE';
}

function societyAttachmentViewerSrc(path = '', zoom = 100) {
  const attachmentPath = String(path || '').trim();
  const safeZoom = Math.max(50, Math.min(200, Number(zoom || 100)));
  return `${attachmentPath}#toolbar=0&navpanes=0&scrollbar=1&zoom=${safeZoom}`;
}

function updateSocietyAttachmentViewerUi() {
  const viewer = window.__societyAttachmentViewerState || null;
  if (!viewer) return;
  const zoomLabel = document.getElementById('societyAttachmentZoomLabel');
  if (zoomLabel) zoomLabel.textContent = `${Number(viewer.zoom || 100)}%`;
  if (viewer.isPdf) {
    const pdfObject = document.getElementById('societyAttachmentPdfObject');
    const pdfEmbed = document.getElementById('societyAttachmentPdfEmbed');
    const nextSrc = societyAttachmentViewerSrc(viewer.path, viewer.zoom);
    if (pdfObject) pdfObject.data = nextSrc;
    if (pdfEmbed) pdfEmbed.src = nextSrc;
    return;
  }
  const image = document.getElementById('societyAttachmentImage');
  if (image) image.style.transform = `scale(${Number(viewer.zoom || 100) / 100})`;
}

function setSocietyAttachmentZoom(nextZoom = 100) {
  if (!window.__societyAttachmentViewerState) return;
  window.__societyAttachmentViewerState.zoom = Math.max(50, Math.min(200, Math.round(Number(nextZoom || 100))));
  updateSocietyAttachmentViewerUi();
}

function zoomInSocietyAttachment() {
  const current = Number(window.__societyAttachmentViewerState?.zoom || 100);
  setSocietyAttachmentZoom(current + 25);
}

function zoomOutSocietyAttachment() {
  const current = Number(window.__societyAttachmentViewerState?.zoom || 100);
  setSocietyAttachmentZoom(current - 25);
}

function resetSocietyAttachmentZoom() {
  setSocietyAttachmentZoom(100);
}

function showSocietyAttachmentViewer(path = '', name = '') {
  const attachmentPath = String(path || '').trim();
  if (!attachmentPath) {
    toast('Attachment not found.', 'error');
    return;
  }
  const attachmentName = String(name || '').trim() || 'Attachment / Receipt';
  const isPdf = societyAttachmentIsPdf(attachmentPath, attachmentName);
  const extension = societyAttachmentExtension(attachmentPath, attachmentName);
  window.__societyAttachmentViewerState = { path: attachmentPath, name: attachmentName, isPdf, zoom: 100 };
  const viewerBody = isPdf
    ? `
      <div class="society-attachment-pdf-wrap">
        <div class="society-attachment-pdf-surface">
          <object
            id="societyAttachmentPdfObject"
            class="society-attachment-frame"
            data="${escHtml(societyAttachmentViewerSrc(attachmentPath, 100))}"
            type="application/pdf"
          >
            <embed
              id="societyAttachmentPdfEmbed"
              class="society-attachment-frame"
              src="${escHtml(societyAttachmentViewerSrc(attachmentPath, 100))}"
              type="application/pdf"
            >
            <div class="society-attachment-fallback">
              <div class="society-attachment-fallback-icon">PDF</div>
              <div class="society-attachment-fallback-title">Inline PDF preview is unavailable</div>
              <div class="society-attachment-fallback-copy">Your browser can still open or download this receipt safely from the buttons above.</div>
              <div class="society-attachment-fallback-actions">
                <a class="btn btn-s" href="${escHtml(attachmentPath)}" target="_blank" rel="noopener">Open Full File</a>
                <a class="btn btn-s" href="${escHtml(attachmentPath)}" download="${escHtml(attachmentName)}">Download PDF</a>
              </div>
            </div>
          </object>
        </div>
      </div>`
    : `<div class="society-attachment-image-wrap"><img id="societyAttachmentImage" class="society-attachment-image" src="${escHtml(attachmentPath)}" alt="${escHtml(attachmentName)}"></div>`;
  window.__modalClassName = 'modal-wide society-attachment-modal';
  showModal(`
    <div class="society-attachment-shell" role="dialog" aria-modal="true" aria-label="${escHtml(attachmentName)}">
      <div class="society-attachment-header">
        <div class="society-attachment-badge">${escHtml(extension.slice(0, 4))}</div>
        <div class="society-attachment-meta">
          <div class="society-attachment-name">${escHtml(attachmentName)}</div>
          <div class="society-attachment-type">
            <span>${isPdf ? 'PDF' : 'Image'}</span>
            <span class="society-attachment-dot">&bull;</span>
            <span>${escHtml(extension)}</span>
            <span class="society-attachment-dot">&bull;</span>
            <span>${isPdf ? 'Inline preview' : 'Zoom and pan preview'}</span>
          </div>
        </div>
        <div class="society-attachment-header-actions">
          <a class="btn btn-s" href="${escHtml(attachmentPath)}" download="${escHtml(attachmentName)}">Download</a>
          <a class="btn btn-p" href="${escHtml(attachmentPath)}" target="_blank" rel="noopener">Open Full</a>
          <button type="button" class="btn btn-g society-attachment-close-btn" onclick="closeModal();window.__modalClassName='';window.__societyAttachmentViewerState=null;">x</button>
        </div>
      </div>
      <div class="society-attachment-stage-shell">
        <div class="society-attachment-stage">
          ${viewerBody}
          <div class="society-attachment-toolbar">
            <button type="button" class="society-attachment-tool-btn" onclick="zoomOutSocietyAttachment()">-</button>
            <span id="societyAttachmentZoomLabel" class="society-attachment-zoom-label">100%</span>
            <button type="button" class="society-attachment-tool-btn" onclick="zoomInSocietyAttachment()">+</button>
            <div class="society-attachment-tool-divider"></div>
            <button type="button" class="society-attachment-tool-btn" onclick="resetSocietyAttachmentZoom()">Reset</button>
          </div>
        </div>
      </div>
    </div>
  `);
  updateSocietyAttachmentViewerUi();
  window.__modalClassName = '';
}

function syncExpenseCategoryInputs() {
  const categoryInput = document.getElementById('eCategory');
  const subcategoryInput = document.getElementById('eSubcategory');
  const summary = document.getElementById('expenseCategorySummary');
  const trigger = document.querySelector('.expense-cat-picker-trigger');
  document.querySelectorAll('#ex-categories button').forEach(btn=>btn.classList.toggle('chosen',btn.value===_expenseCategoryPickerState.category));
  if (categoryInput) categoryInput.value = _expenseCategoryPickerState.category || '';
  if (subcategoryInput) subcategoryInput.value = _expenseCategoryPickerState.subcategory || '';
  if (trigger) trigger.setAttribute('aria-expanded', _expenseCategoryPickerState.open ? 'true' : 'false');
  if (summary) {
    const text = expenseCategoryDisplayText(_expenseCategoryPickerState.category, _expenseCategoryPickerState.subcategory);
    summary.innerHTML = text
      ? `<span style="font-weight:700;color:var(--t1)">${escHtml(text)}</span>`
      : `<span style="color:var(--t3)">Choose a category and optional subcategory</span>`;
  }
}

function selectedExpenseCategoryMeta() {
  const categoryName = String(_expenseCategoryPickerState.category || '').trim().toLowerCase();
  return (_expenseCategoryLibrary || []).find((item) => String(item?.name || '').trim().toLowerCase() === categoryName) || null;
}

const EXPENSE_CATEGORY_ICON_PRESETS = [
  { icon: '🍜', words: ['food', 'dining', 'meal', 'lunch', 'dinner', 'restaurant', 'eat', 'snack', 'beverage'] },
  { icon: '☕', words: ['coffee', 'tea', 'cafe', 'drink'] },
  { icon: '🧑‍🤝‍🧑', words: ['social', 'friend', 'friends', 'community', 'life', 'network'] },
  { icon: '🎉', words: ['party', 'celebration', 'event', 'fun'] },
  { icon: '🐶', words: ['pet', 'pets', 'dog', 'cat', 'animal'] },
  { icon: '🚕', words: ['transport', 'travel', 'taxi', 'bus', 'car', 'fuel', 'petrol', 'metro', 'train'] },
  { icon: '✈️', words: ['flight', 'trip', 'vacation', 'tour', 'holiday'] },
  { icon: '🏠', words: ['house', 'home', 'household', 'rent', 'furniture', 'kitchen'] },
  { icon: '🧥', words: ['apparel', 'clothing', 'fashion', 'laundry', 'shoe', 'shoes'] },
  { icon: '💄', words: ['beauty', 'cosmetic', 'makeup', 'salon', 'skincare'] },
  { icon: '🧘', words: ['health', 'fitness', 'wellness', 'yoga', 'hospital', 'medicine', 'medical'] },
  { icon: '📚', words: ['education', 'study', 'school', 'college', 'book', 'course', 'learning'] },
  { icon: '🎁', words: ['gift', 'gifts', 'present', 'donation', 'charity'] },
  { icon: '🖼️', words: ['culture', 'art', 'music', 'movie', 'cinema', 'book', 'books'] },
  { icon: '💼', words: ['office', 'work', 'business', 'job'] },
  { icon: '📱', words: ['mobile', 'phone', 'app', 'internet', 'subscription', 'software'] },
  { icon: '💡', words: ['bill', 'electricity', 'utility', 'utilities'] },
  { icon: '🛒', words: ['grocery', 'groceries', 'shopping', 'mart', 'store'] },
  { icon: '💰', words: ['investment', 'saving', 'salary', 'income', 'money'] },
  { icon: '📦', words: ['other', 'misc', 'miscellaneous', 'general'] },
];

function suggestExpenseCategoryIcon(name = '') {
  const raw = String(name || '').trim().toLowerCase();
  if (!raw) return '📦';
  const match = EXPENSE_CATEGORY_ICON_PRESETS.find((preset) => preset.words.some((word) => raw.includes(word)));
  return match?.icon || '📦';
}

function expenseCategoryEditorIconOptions(name = '', currentIcon = '') {
  const raw = String(name || '').trim().toLowerCase();
  const matches = EXPENSE_CATEGORY_ICON_PRESETS
    .filter((preset) => !raw || preset.words.some((word) => raw.includes(word)))
    .map((preset) => preset.icon);
  const suggested = suggestExpenseCategoryIcon(name);
  return [...new Set([suggested, currentIcon || '', ...matches, '📦', '🛒', '🍜', '🏠', '💼', '🎁'])].filter(Boolean).slice(0, 8);
}

function renderExpenseCategoryEditorIconOptions(name = '', currentIcon = '') {
  const selected = String(currentIcon || '').trim();
  return expenseCategoryEditorIconOptions(name, currentIcon).map((icon) => `
    <button
      type="button"
      class="btn btn-g btn-sm"
      onclick='selectExpenseCategoryEditorIcon(${toJsArg(icon)})'
      style="min-width:42px;height:38px;padding:0;border-radius:12px;${selected === icon ? 'border-color:var(--green);box-shadow:0 0 0 2px rgba(29,110,70,.12);' : ''}"
      title="Use ${icon}"
    >${escHtml(icon)}</button>`).join('');
}

function renderExpenseCategoryPickerField(category = '', subcategory = '') {
  _expenseCategoryPickerState = {
    ..._expenseCategoryPickerState,
    open: false,
    manage: false,
    category: String(category || '').trim(),
    subcategory: String(subcategory || '').trim(),
    expanded: null,
    editor: null,
    standalone: false,
  };
  return `
    <div class="expense-cat-picker-field">
      <input type="hidden" id="eCategory" value="${escHtml(_expenseCategoryPickerState.category)}">
      <input type="hidden" id="eSubcategory" value="${escHtml(_expenseCategoryPickerState.subcategory)}">
      <button
        type="button"
        class="expense-cat-picker-trigger"
        onclick="toggleExpenseCategoryPanel()"
        aria-haspopup="dialog"
        aria-expanded="${_expenseCategoryPickerState.open ? 'true' : 'false'}"
      >
        <span id="expenseCategorySummary">${expenseCategoryDisplayText(category, subcategory)
          ? `<span style="font-weight:700;color:var(--t1)">${escHtml(expenseCategoryDisplayText(category, subcategory))}</span>`
          : `<span style="color:var(--t3)">Choose a category and optional subcategory</span>`}</span>
        <span class="expense-cat-picker-trigger-meta">
          <span class="expense-cat-picker-trigger-label">Browse</span>
          <span class="expense-cat-picker-trigger-caret">${_expenseCategoryPickerState.open ? '&uarr;' : '&darr;'}</span>
        </span>
      </button>
      <div id="expenseCategoryPanelWrap" class="expense-cat-picker-popover" style="display:none"></div>
    </div>`;
}

function renderExpenseCategoryEditor(editor, category = null, subcategory = null) {
  if (!editor) return '';
  const isSub = editor.type.includes('subcategory');
  const title = editor.type.endsWith('add')
    ? (isSub ? 'Add subcategory' : 'Add category')
    : (isSub ? 'Edit subcategory' : 'Edit category');
  const currentIcon = String(editor.icon || suggestExpenseCategoryIcon(editor.name || '')).trim() || '📦';
  const isInlineEdit = editor.type.endsWith('edit');
  if (isInlineEdit) {
    return `
      <div style="margin-top:10px;padding:10px 12px;border:1px solid rgba(29,110,70,.16);border-radius:14px;background:linear-gradient(180deg,#fcfffd 0%,#f5fbf7 100%)">
        <div style="display:grid;gap:10px;grid-template-columns:${isSub ? 'minmax(0,1fr) auto auto' : 'minmax(0,1fr) 74px auto auto'};align-items:end">
          <label class="fl" style="margin:0">
            <span style="font-size:11px;font-weight:800;color:var(--em);text-transform:uppercase;letter-spacing:.06em">${isSub ? 'Subcategory' : 'Category'}</span>
            <input class="fi" id="expenseCategoryEditorName" value="${escHtml(editor.name || '')}" maxlength="80" placeholder="${isSub ? 'Lunch' : 'Food'}" oninput="expenseCategoryEditorNameChanged(this.value)">
          </label>
          ${isSub ? '' : `
            <label class="fl" style="margin:0">
              <span style="font-size:11px;font-weight:800;color:var(--em);text-transform:uppercase;letter-spacing:.06em">Icon</span>
              <input class="fi" id="expenseCategoryEditorIcon" value="${escHtml(currentIcon)}" maxlength="12" placeholder="🍜" oninput="expenseCategoryEditorIconChanged(this.value)" style="text-align:center;padding-left:8px;padding-right:8px">
            </label>`}
          <button type="button" class="btn btn-p btn-sm" onclick="saveExpenseCategoryEditor()">Save</button>
          <button type="button" class="btn btn-g btn-sm" onclick="cancelExpenseCategoryEditor()">Cancel</button>
        </div>
        ${isSub ? '' : `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px">
            <div id="expenseCategoryEditorIconPreview" style="display:flex;align-items:center;justify-content:center;width:40px;height:34px;border:1px solid var(--line);border-radius:10px;background:#fff;font-size:20px">${escHtml(currentIcon)}</div>
            <div id="expenseCategoryEditorIconOptions" style="display:flex;gap:6px;flex-wrap:wrap">${renderExpenseCategoryEditorIconOptions(editor.name || '', currentIcon)}</div>
          </div>`}
        ${editor.error ? `<div style="margin-top:8px;padding:8px 10px;border:1px solid rgba(220,38,38,.15);border-radius:10px;background:#fff5f5;color:#b91c1c;font-size:12px;font-weight:600">${escHtml(editor.error)}</div>` : ''}
        ${(category || subcategory) ? `<div style="margin-top:8px;font-size:11px;color:var(--t2)">${category ? `Inside <strong>${escHtml(category.name)}</strong>` : ''}${subcategory ? `Editing <strong>${escHtml(subcategory.name)}</strong>` : ''}</div>` : ''}
      </div>`;
  }
  return `
    <div style="margin-top:10px;padding:12px;border:1px solid var(--line);border-radius:14px;background:#fff">
      <div style="font-size:12px;font-weight:800;color:var(--em);text-transform:uppercase;letter-spacing:.08em;margin-bottom:10px">${title}</div>
      <div style="display:grid;gap:10px;grid-template-columns:${isSub ? '1fr auto auto' : '1fr 84px auto auto'};align-items:end">
        <label class="fl" style="margin:0">Name<input class="fi" id="expenseCategoryEditorName" value="${escHtml(editor.name || '')}" maxlength="80" placeholder="${isSub ? 'Lunch' : 'Food'}" oninput="expenseCategoryEditorNameChanged(this.value)"></label>
        ${isSub ? '' : `<label class="fl" style="margin:0">Icon<input class="fi" id="expenseCategoryEditorIcon" value="${escHtml(currentIcon)}" maxlength="12" placeholder="🍜" oninput="expenseCategoryEditorIconChanged(this.value)"></label>`}
        <button type="button" class="btn btn-p btn-sm" onclick="saveExpenseCategoryEditor()">${editor.type.endsWith('add') ? 'Add' : 'Save'}</button>
        <button type="button" class="btn btn-g btn-sm" onclick="cancelExpenseCategoryEditor()">Cancel</button>
      </div>
      ${isSub ? '' : `
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px">
          <div id="expenseCategoryEditorIconPreview" style="display:flex;align-items:center;justify-content:center;width:46px;height:40px;border:1px solid var(--line);border-radius:12px;background:#f8fafc;font-size:22px">${escHtml(currentIcon)}</div>
          <div style="font-size:12px;color:var(--t2);min-width:120px">Auto-suggested from name. You can still change it.</div>
          <div id="expenseCategoryEditorIconOptions" style="display:flex;gap:8px;flex-wrap:wrap">${renderExpenseCategoryEditorIconOptions(editor.name || '', currentIcon)}</div>
        </div>`}
      ${editor.error ? `<div style="margin-top:10px;padding:10px 12px;border:1px solid rgba(220,38,38,.15);border-radius:12px;background:#fff5f5;color:#b91c1c;font-size:12px;font-weight:600">${escHtml(editor.error)}</div>` : ''}
      ${(category || subcategory) ? `<div style="margin-top:8px;font-size:12px;color:var(--t2)">${category ? `Category: <strong>${escHtml(category.name)}</strong>` : ''}${subcategory ? ` &middot; Editing <strong>${escHtml(subcategory.name)}</strong>` : ''}</div>` : ''}
    </div>`;
}

function renderExpenseCategoryManagerHtml(standalone = false) {
  const editor = _expenseCategoryPickerState.editor;
  return `
    <div class="expense-cat-manager ${standalone ? 'is-standalone' : ''}">
      <div class="expense-cat-manager-shell">
        <div class="expense-cat-manager-top">
          <div>
            <div class="expense-cat-manager-title">${standalone ? 'Organize your category library' : 'Expense Categories'}</div>
            <div class="expense-cat-manager-sub">Global defaults are visible to everyone. Custom categories belong only to you.</div>
          </div>
          <div class="expense-cat-manager-top-actions">
            <button type="button" class="btn btn-s btn-sm expense-cat-add-btn" onclick="beginAddExpenseCategory()">+ Add Category</button>
            ${standalone ? '' : `<button type="button" class="btn btn-g btn-sm expense-cat-switch-btn" onclick="toggleExpenseCategoryManager()">Back</button>`}
          </div>
        </div>
        ${editor && editor.type === 'category-add' ? `<div class="expense-cat-editor-wrap">${renderExpenseCategoryEditor(editor)}</div>` : ''}
        <div class="expense-cat-list">
          ${(_expenseCategoryLibrary || []).map((category) => {
            const categoryKey = String(category.id);
            const catEditor = editor && editor.type === 'category-edit' && String(editor.categoryId) === categoryKey ? renderExpenseCategoryEditor(editor, category) : '';
            const subAddEditor = editor && editor.type === 'subcategory-add' && String(editor.categoryId) === categoryKey ? renderExpenseCategoryEditor(editor, category) : '';
            const expanded = String(_expenseCategoryPickerState.expanded || '') === categoryKey;
            return `
              <div class="expense-cat-card">
                <div class="expense-cat-card-head">
                  <div class="expense-cat-card-main">
                    <div class="expense-cat-card-icon">${escHtml(category.icon && category.icon!=='📦'?category.icon:category.name.slice(0,2).toUpperCase())}</div>
                    <div>
                      <div class="expense-cat-card-name-row">
                        <div class="expense-cat-card-name">${escHtml(category.name)}</div>
                        <span class="expense-cat-badge ${category.is_global ? 'is-default' : 'is-custom'}">${category.is_global ? 'Default' : 'Yours'}</span>
                      </div>
                      <div class="expense-cat-card-meta">${category.is_global ? 'Available to everyone' : 'Visible only to you'}${category.subcategories?.length ? ` · ${category.subcategories.length} subcategories` : ''}</div>
                    </div>
                  </div>
                  <div class="expense-cat-card-actions">
                    ${category.can_edit ? `<button type="button" class="expense-cat-icon-btn" title="Edit category" aria-label="Edit category" onclick='beginEditExpenseCategory(${toJsArg(categoryKey)})'><span class="expense-cat-icon-glyph">${EXPENSE_CATEGORY_ACTION_ICONS.edit}</span></button>` : ''}
                    ${category.can_delete ? `<button type="button" class="expense-cat-icon-btn danger" title="Delete category" aria-label="Delete category" onclick='removeExpenseCategory(${toJsArg(categoryKey)})'><span class="expense-cat-icon-glyph">${EXPENSE_CATEGORY_ACTION_ICONS.delete}</span></button>` : ''}
                    ${category.can_add_subcategories ? `<button type="button" class="expense-cat-icon-btn" title="Add subcategory" aria-label="Add subcategory" onclick='beginAddExpenseSubcategory(${toJsArg(categoryKey)})'><span class="expense-cat-icon-glyph">${EXPENSE_CATEGORY_ACTION_ICONS.addSub}</span></button>` : ''}
                    <button type="button" class="expense-cat-icon-btn expense-cat-chevron-btn" title="${expanded ? 'Collapse subcategories' : 'Expand subcategories'}" aria-label="${expanded ? 'Collapse subcategories' : 'Expand subcategories'}" onclick='toggleExpenseCategoryExpanded(${toJsArg(categoryKey)})'><span class="expense-cat-icon-glyph">${expanded ? EXPENSE_CATEGORY_ACTION_ICONS.collapse : EXPENSE_CATEGORY_ACTION_ICONS.expand}</span></button>
                  </div>
                </div>
                ${!expanded && category.subcategories?.length?`<div class="ep-subs">${category.subcategories.slice(0,3).map(sub=>`<span>${escHtml(sub.name)}</span>`).join('')}${category.subcategories.length>3?'+'+(category.subcategories.length-3):''}</div>`:''}
                ${catEditor ? `<div class="expense-cat-editor-wrap">${catEditor}</div>` : ''}
                ${expanded ? `
                  <div class="expense-cat-card-body">
                    ${subAddEditor ? `<div class="expense-cat-editor-wrap">${subAddEditor}</div>` : ''}
                    <div class="expense-cat-sub-list">
                      ${(category.subcategories || []).length
                        ? category.subcategories.map((sub) => {
                            const subEditor = editor && editor.type === 'subcategory-edit' && Number(editor.subcategoryId) === Number(sub.id)
                              ? renderExpenseCategoryEditor(editor, category, sub)
                              : '';
                            return `
                              <div class="expense-cat-sub-row">
                                <div class="expense-cat-sub-row-top">
                                  <div class="expense-cat-sub-name">${escHtml(sub.name)}</div>
                                  <div class="expense-cat-sub-actions">
                                    <span class="expense-cat-badge ${sub.is_global ? 'is-default' : 'is-custom'}">${sub.is_global ? 'Default' : 'Yours'}</span>
                                    ${sub.can_edit ? `<button type="button" class="expense-cat-icon-btn" title="Edit subcategory" aria-label="Edit subcategory" onclick="beginEditExpenseSubcategory(${Number(category.id)}, ${Number(sub.id)})"><span class="expense-cat-icon-glyph">${EXPENSE_CATEGORY_ACTION_ICONS.edit}</span></button>` : ''}
                                    ${sub.can_delete ? `<button type="button" class="expense-cat-icon-btn danger" title="Delete subcategory" aria-label="Delete subcategory" onclick="removeExpenseSubcategory(${Number(sub.id)})"><span class="expense-cat-icon-glyph">${EXPENSE_CATEGORY_ACTION_ICONS.delete}</span></button>` : ''}
                                  </div>
                                </div>
                                ${subEditor ? `<div class="expense-cat-editor-wrap">${subEditor}</div>` : ''}
                              </div>`;
                          }).join('')
                        : `<div class="expense-cat-empty">No subcategories yet.</div>`}
                    </div>
                  </div>` : ''}
              </div>`;
          }).join('')}
        </div>
      </div>
    </div>`;
}

function renderExpenseCategoryPickerHtml() {
  const activeCategory = selectedExpenseCategoryMeta();
  return `
    <div style="padding:14px;border:1px solid var(--line);border-radius:18px;background:#fbfcfd">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <div>
          <div style="font-size:14px;font-weight:800;color:var(--t1)">Category</div>
          <div style="font-size:12px;color:var(--t2)">Choose a main category, then an optional subcategory.</div>
        </div>
        <button type="button" class="btn btn-s btn-sm" onclick="toggleExpenseCategoryManager()">Manage</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">
        ${(_expenseCategoryLibrary || []).map((item) => {
          const isActive = String(item.name || '').trim().toLowerCase() === String(_expenseCategoryPickerState.category || '').trim().toLowerCase();
          return `
            <button
              type="button"
              onclick='pickExpenseCategory(${toJsArg(item.name || "")})'
              style="padding:12px 10px;border-radius:14px;border:1px solid ${isActive ? 'rgba(20,90,60,.28)' : 'var(--line)'};background:${isActive ? 'linear-gradient(180deg,#eef8f1 0%,#e4f3ea 100%)' : '#fff'};text-align:left;cursor:pointer"
            >
              <div style="font-size:16px;font-weight:800;color:var(--t1)">${escHtml(item.icon || '📦')} ${escHtml(item.name)}</div>
              <div style="margin-top:4px;font-size:11px;color:var(--t2)">${item.subcategories?.length ? `${item.subcategories.length} subcategories` : item.is_global ? 'Default' : 'Custom'}</div>
            </button>`;
        }).join('')}
      </div>
      ${activeCategory ? `
        <div style="margin-top:14px;padding:14px;border-radius:16px;background:#fff;border:1px solid var(--line)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <div>
              <div style="font-size:15px;font-weight:800;color:var(--t1)">${escHtml(activeCategory.icon || '📦')} ${escHtml(activeCategory.name)}</div>
              <div style="font-size:12px;color:var(--t2);margin-top:3px">Subcategory is optional.</div>
            </div>
            ${_expenseCategoryPickerState.subcategory ? `<button type="button" class="btn btn-g btn-sm" onclick='pickExpenseCategory(${toJsArg(activeCategory.name)}, "")'>Clear subcategory</button>` : ''}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            ${(activeCategory.subcategories || []).length
              ? activeCategory.subcategories.map((sub) => {
                  const activeSub = String(sub.name || '').trim().toLowerCase() === String(_expenseCategoryPickerState.subcategory || '').trim().toLowerCase();
                  return `<button type="button" class="chip ${activeSub ? 'active' : ''}" onclick='pickExpenseCategory(${toJsArg(activeCategory.name)}, ${toJsArg(sub.name)})'>${escHtml(sub.name)}</button>`;
                }).join('')
              : `<span style="font-size:12px;color:var(--t3)">No subcategories yet.</span>`}
          </div>
        </div>` : ''}
    </div>`;
}

function renderExpenseCategoryPopupHtml() {
  const activeCategory = selectedExpenseCategoryMeta();
  return `
    <div class="expense-cat-picker-sheet">
      <div class="expense-cat-picker-sheet-head">
        <div>
          <div class="expense-cat-picker-sheet-title">Choose category</div>
          <div class="expense-cat-picker-sheet-sub">Pick a main category, then an optional subcategory.</div>
        </div>
        <button type="button" class="expense-cat-picker-close" onclick="toggleExpenseCategoryPanel(false)" aria-label="Close category picker">&times;</button>
      </div>
      <div class="expense-cat-picker-grid">
        ${(_expenseCategoryLibrary || []).map((item,index) => {
          const isActive = String(item.name || '').trim().toLowerCase() === String(_expenseCategoryPickerState.category || '').trim().toLowerCase();
          const subcategories = Array.isArray(item.subcategories) ? item.subcategories : [];
          return `
            <div class="expense-cat-picker-card ${isActive ? 'active' : ''}">
              <button
                type="button"
                class="expense-cat-picker-card-trigger"
                onclick='pickExpenseCategory(${toJsArg(item.name || "")}, "", ${subcategories.length ? 'false' : 'true'})'
              >
                <div class="expense-cat-picker-card-name"><span class="ep-initial" style="background:${['#b45638','#9250a0','#3259b6','#27796c','#ae690a'][index%5]}">${escHtml(item.name.slice(0,2).toUpperCase())}</span> ${escHtml(item.name)}</div>
                <div class="expense-cat-picker-card-meta">${subcategories.length ? `${subcategories.length} ${subcategories.length===1?'subcategory':'subcategories'}` : item.is_global ? 'Default category' : 'Custom category'}</div>
              </button>
              ${isActive ? `
                <div class="expense-cat-picker-inline-subsheet">
                  <div class="expense-cat-picker-inline-subhead">
                    <span class="expense-cat-picker-inline-label">Subcategory</span>
                    <div class="expense-cat-picker-inline-actions">
                      ${_expenseCategoryPickerState.subcategory ? `<button type="button" class="btn btn-g btn-sm" onclick='pickExpenseCategory(${toJsArg(item.name || "")}, "", false)'>Clear</button>` : ''}
                      <button type="button" class="btn btn-s btn-sm" onclick='pickExpenseCategory(${toJsArg(item.name || "")}, ${toJsArg(_expenseCategoryPickerState.subcategory || "")}, true)'>Done</button>
                    </div>
                  </div>
                  <div class="expense-cat-picker-chip-row compact">
                    ${subcategories.length
                      ? subcategories.map((sub) => {
                          const activeSub = String(sub.name || '').trim().toLowerCase() === String(_expenseCategoryPickerState.subcategory || '').trim().toLowerCase();
                          return `<button type="button" class="chip ${activeSub ? 'active' : ''}" onclick='pickExpenseCategory(${toJsArg(item.name || "")}, ${toJsArg(sub.name)}, true)'>${escHtml(sub.name)}</button>`;
                        }).join('')
                      : `<span class="expense-cat-picker-empty">No subcategories yet. Use the category only.</span>`}
                  </div>
                </div>` : ''}
            </div>`;
        }).join('')}
      </div>
      <div class="expense-cat-picker-sheet-footer">
        <button type="button" class="btn btn-g btn-sm" onclick="showExpenseCategoriesManager()">Manage Categories</button>
        ${expenseCategoryDisplayText(_expenseCategoryPickerState.category, _expenseCategoryPickerState.subcategory) ? `<button type="button" class="btn btn-g btn-sm" onclick="clearExpenseCategorySelection();toggleExpenseCategoryPanel(false)">Clear</button>` : ''}
      </div>
    </div>`;
}

function renderExpenseCategoryPanel() {
  const wrap = document.getElementById(_expenseCategoryPickerState.standalone ? 'expenseCategoryStandaloneManager' : 'expenseCategoryPanelWrap');
  if (!wrap) return;
  const existingList = wrap.querySelector('.expense-cat-list');
  if (existingList) _expenseCategoryManagerScrollTop = existingList.scrollTop || 0;
  wrap.style.display = '';
  wrap.innerHTML = _expenseCategoryPickerState.manage
    ? renderExpenseCategoryManagerHtml(_expenseCategoryPickerState.standalone)
    : renderExpenseCategoryPopupHtml();
  const nextList = wrap.querySelector('.expense-cat-list');
  if (nextList && _expenseCategoryPickerState.manage) nextList.scrollTop = _expenseCategoryManagerScrollTop;
  syncExpenseCategoryInputs();
}

async function toggleExpenseCategoryPanel(forceOpen = null) {
  _expenseCategoryPickerState.standalone = false;
  _expenseCategoryPickerState.open = forceOpen == null ? !_expenseCategoryPickerState.open : !!forceOpen;
  const wrap = document.getElementById('expenseCategoryPanelWrap');
  if (!wrap) return;
  wrap.style.display = _expenseCategoryPickerState.open ? '' : 'none';
  if (_expenseCategoryPickerState.open) {
    if (!_expenseCategoryLibrary.length) await loadExpenseCategories();
    renderExpenseCategoryPanel();
  }
  syncExpenseCategoryInputs();
}

function toggleExpenseCategoryManager(force = null) {
  _expenseCategoryPickerState.manage = force == null ? !_expenseCategoryPickerState.manage : !!force;
  _expenseCategoryPickerState.open = true;
  _expenseCategoryPickerState.editor = null;
  renderExpenseCategoryPanel();
}

function toggleExpenseCategoryExpanded(categoryId) {
  _expenseCategoryPickerState.expanded = String(_expenseCategoryPickerState.expanded || '') === String(categoryId || '') ? null : String(categoryId || '');
  renderExpenseCategoryPanel();
}

function pickExpenseCategory(category, subcategory = '', closePicker = false) {
  _expenseCategoryPickerState.category = String(category || '').trim();
  _expenseCategoryPickerState.subcategory = String(subcategory || '').trim();
  syncExpenseCategoryInputs();
  if (closePicker) {
    _expenseCategoryPickerState.open = false;
    const wrap = document.getElementById('expenseCategoryPanelWrap');
    if (wrap) wrap.style.display = 'none';
    return;
  }
  renderExpenseCategoryPanel();
}

function clearExpenseCategorySelection() {
  _expenseCategoryPickerState.category = '';
  _expenseCategoryPickerState.subcategory = '';
  syncExpenseCategoryInputs();
  renderExpenseCategoryPanel();
}

function beginAddExpenseCategory() {
  _expenseCategoryPickerState.editor = { type: 'category-add', name: '', icon: '', error: '' };
  renderExpenseCategoryPanel();
}

function beginEditExpenseCategory(categoryId) {
  const category = (_expenseCategoryLibrary || []).find((item) => String(item.id) === String(categoryId));
  if (!category) return;
  _expenseCategoryPickerState.expanded = String(category.id || '');
  _expenseCategoryPickerState.editor = { type: 'category-edit', categoryId: String(category.id), name: category.name || '', icon: category.icon || '', error: '' };
  renderExpenseCategoryPanel();
}

async function ensureEditableExpenseCategoryId(categoryId) {
  const category = (_expenseCategoryLibrary || []).find((item) => String(item.id) === String(categoryId));
  if (!category) return null;
  if (!category.is_legacy) return String(category.id);
  const data = await api('/api/expenses/categories', {
    method: 'POST',
    body: { name: category.name, icon: suggestExpenseCategoryIcon(category.name) },
  });
  if (!data || data.success === false) throw new Error(data?.error || 'Could not prepare this category');
  _expenseCategories = (data?.categories || []).filter(Boolean);
  _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
  const nextCategory = (_expenseCategoryLibrary || []).find((item) => String(item.name || '').trim().toLowerCase() === String(category.name || '').trim().toLowerCase() && !item.is_legacy);
  return nextCategory ? String(nextCategory.id) : null;
}

async function beginAddExpenseSubcategory(categoryId) {
  try {
    const resolvedCategoryId = await ensureEditableExpenseCategoryId(categoryId);
    if (!resolvedCategoryId) return;
    _expenseCategoryPickerState.expanded = String(resolvedCategoryId);
    _expenseCategoryPickerState.editor = { type: 'subcategory-add', categoryId: String(resolvedCategoryId), name: '', error: '' };
    renderExpenseCategoryPanel();
  } catch (err) {
    toast(err?.message || 'Could not open subcategory editor', 'error');
  }
}

function beginEditExpenseSubcategory(categoryId, subcategoryId) {
  const category = (_expenseCategoryLibrary || []).find((item) => String(item.id) === String(categoryId));
  const sub = (category?.subcategories || []).find((item) => Number(item.id) === Number(subcategoryId));
  if (!category || !sub) return;
  _expenseCategoryPickerState.expanded = String(category.id || '');
  _expenseCategoryPickerState.editor = { type: 'subcategory-edit', categoryId: String(category.id), subcategoryId: Number(subcategoryId), name: sub.name || '', error: '' };
  renderExpenseCategoryPanel();
}

function cancelExpenseCategoryEditor() {
  _expenseCategoryPickerState.editor = null;
  renderExpenseCategoryPanel();
}

function expenseCategoryEditorNameChanged(value) {
  const editor = _expenseCategoryPickerState.editor;
  if (!editor) return;
  const nextName = String(value || '');
  const suggested = suggestExpenseCategoryIcon(nextName);
  const iconInput = document.getElementById('expenseCategoryEditorIcon');
  const preview = document.getElementById('expenseCategoryEditorIconPreview');
  const options = document.getElementById('expenseCategoryEditorIconOptions');
  const currentIcon = String(iconInput?.value || editor.icon || '').trim();
  const previousAuto = String(editor.auto_icon || '').trim();
  let nextIcon = currentIcon;
  if (!editor.type.includes('subcategory') && (!currentIcon || currentIcon === previousAuto)) {
    nextIcon = suggested;
    if (iconInput) iconInput.value = suggested;
  }
  _expenseCategoryPickerState.editor = { ...editor, name: nextName, icon: nextIcon, auto_icon: suggested };
  if (preview) preview.textContent = nextIcon || suggested || '📦';
  if (options && !editor.type.includes('subcategory')) {
    options.innerHTML = renderExpenseCategoryEditorIconOptions(nextName, nextIcon || suggested);
  }
}

function expenseCategoryEditorIconChanged(value) {
  const editor = _expenseCategoryPickerState.editor;
  if (!editor) return;
  const nextIcon = String(value || '').trim();
  const preview = document.getElementById('expenseCategoryEditorIconPreview');
  const options = document.getElementById('expenseCategoryEditorIconOptions');
  _expenseCategoryPickerState.editor = { ...editor, icon: nextIcon };
  if (preview) preview.textContent = nextIcon || '📦';
  if (options && !editor.type.includes('subcategory')) {
    options.innerHTML = renderExpenseCategoryEditorIconOptions(editor.name || '', nextIcon);
  }
}

function selectExpenseCategoryEditorIcon(icon) {
  const iconInput = document.getElementById('expenseCategoryEditorIcon');
  if (iconInput) iconInput.value = String(icon || '');
  expenseCategoryEditorIconChanged(icon);
}

async function saveExpenseCategoryEditor() {
  const editor = _expenseCategoryPickerState.editor;
  if (!editor) return;
  const name = document.getElementById('expenseCategoryEditorName')?.value?.trim() || '';
  const icon = document.getElementById('expenseCategoryEditorIcon')?.value?.trim() || '';
  if (!name) {
    _expenseCategoryPickerState.editor = { ...editor, name, icon, error: 'Please enter a name.' };
    renderExpenseCategoryPanel();
    return;
  }
  try {
    let data = null;
    if (editor.type === 'category-add') data = await api('/api/expenses/categories', { method: 'POST', body: { name, icon } });
    if (editor.type === 'category-edit') data = await api(`/api/expenses/categories/${editor.categoryId}`, { method: 'PUT', body: { name, icon } });
    if (editor.type === 'subcategory-add') data = await api(`/api/expenses/categories/${editor.categoryId}/subcategories`, { method: 'POST', body: { name } });
    if (editor.type === 'subcategory-edit') data = await api(`/api/expenses/subcategories/${editor.subcategoryId}`, { method: 'PUT', body: { name } });
    if (!data || data.success === false) {
      const rawMessage = String(data?.error || 'Could not save category').trim();
      _expenseCategoryPickerState.editor = {
        ...editor,
        name,
        icon,
        error: /already exists/i.test(rawMessage) ? rawMessage : 'Could not save category.',
      };
      renderExpenseCategoryPanel();
      return;
    }
    _expenseCategories = (data?.categories || []).filter(Boolean);
    _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
    _expenseCategoryPickerState.editor = null;
    toast(editor.type.endsWith('add') ? 'Saved' : 'Updated', 'success');
    renderExpenseCategoryPanel();
  } catch (err) {
    const rawMessage = String(err?.message || 'Could not save category').trim();
    _expenseCategoryPickerState.editor = {
      ...editor,
      name,
      icon,
      error: /already exists/i.test(rawMessage) ? rawMessage : 'Could not save category.',
    };
    renderExpenseCategoryPanel();
  }
}

async function removeExpenseCategory(categoryId) {
  if (!confirm('Delete this category and its subcategories?')) return;
  const selectedCategoryName = String(_expenseCategoryPickerState.category || '').trim().toLowerCase();
  try {
    const data = await api(`/api/expenses/categories/${categoryId}`, { method: 'DELETE' });
    _expenseCategories = (data?.categories || []).filter(Boolean);
    _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
    const removedStillVisible = (_expenseCategoryLibrary || []).some((item) => Number(item.id) === Number(categoryId) || String(item.name || '').trim().toLowerCase() === selectedCategoryName);
    if (selectedCategoryName && !removedStillVisible) clearExpenseCategorySelection();
    toast('Category deleted', 'success');
    renderExpenseCategoryPanel();
  } catch (err) {
    toast(err.message || 'Could not delete category', 'error');
  }
}

async function removeExpenseSubcategory(subcategoryId) {
  if (!confirm('Delete this subcategory?')) return;
  const currentName = String(_expenseCategoryPickerState.subcategory || '').trim().toLowerCase();
  try {
    const data = await api(`/api/expenses/subcategories/${subcategoryId}`, { method: 'DELETE' });
    _expenseCategories = (data?.categories || []).filter(Boolean);
    _expenseCategoryLibrary = Array.isArray(data?.library) ? data.library : [];
    if (currentName) {
      _expenseCategoryPickerState.subcategory = '';
    }
    toast('Subcategory deleted', 'success');
    renderExpenseCategoryPanel();
  } catch (err) {
    toast(err.message || 'Could not delete subcategory', 'error');
  }
}

async function showExpenseCategoriesManager() {
  _expenseCategoryPickerState = {
    ..._expenseCategoryPickerState,
    open: true,
    manage: true,
    standalone: true,
    expanded: _expenseCategoryPickerState.expanded || null,
    editor: null,
  };
  expensePopup('Manage categories','Edit categories and subcategories','◇', `
    <div id="expenseCategoryStandaloneManager"></div>
    <div class="fa">
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>`);
  document.getElementById('modalContent').classList.add('ex-manager');
  const wrap = document.getElementById('expenseCategoryStandaloneManager');
  if (wrap) {
    wrap.innerHTML = `<div style="padding:16px;color:var(--t2);font-size:14px">Loading categories...</div>`;
  }
  try {
    if (!_expenseCategoryLibrary.length) await loadExpenseCategories();
    renderExpenseCategoryPanel();
  } catch (err) {
    if (wrap) {
      wrap.innerHTML = `<div style="padding:16px;color:var(--red);font-size:14px">${escHtml(err?.message || 'Could not load categories')}</div>`;
    }
  }
}

function expenseCategoryDatalistHtml(selected = '') {
  const unique = [...new Set((_expenseCategories || []).map((value) => String(value || '').trim()).filter(Boolean))];
  if (selected && !unique.includes(selected)) unique.unshift(selected);
  const selectedValue = String(selected || '').trim();
  const toJsArg = (value) => JSON.stringify(String(value ?? ''));
  return `
    <div class="combo-wrap" style="position:relative">
      <input
        class="fi"
        id="eCategory"
        value="${escHtml(selectedValue)}"
        placeholder="Type category"
        maxlength="80"
        autocomplete="off"
        onfocus="showExpenseCategoryAutocomplete()"
        oninput="filterExpenseCategoryAutocomplete()"
        onblur="scheduleHideExpenseCategoryAutocomplete()"
        onkeydown="handleExpenseCategoryAutocompleteKeydown(event)"
      >
      <div
        id="eCategoryMenu"
        style="display:none;position:absolute;left:0;right:0;top:calc(100% + 6px);background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 14px 30px rgba(16,24,40,.12);padding:6px;z-index:9999;max-height:180px;overflow:auto"
        onmousedown="cancelHideExpenseCategoryAutocomplete()"
      >
        ${unique.map((value) => `<button type="button" data-category="${escHtml(value)}" style="display:block;width:100%;text-align:left;padding:9px 10px;border:none;border-radius:10px;background:#fff;color:var(--t1);font-size:14px;cursor:pointer" onmouseenter="this.style.background='var(--bg2)'" onmouseleave="this.style.background='#fff'" onclick='selectExpenseCategoryAutocomplete(${toJsArg(value)})'>${escHtml(value)}</button>`).join('')}
        <div id="eCategoryEmpty" style="display:none;padding:9px 10px;color:var(--t3);font-size:13px">No matching categories</div>
      </div>
    </div>`;
}

function renderExpenseVoiceCard(context = 'expense') {
  if(context==='expense')return `<div class="ep-voice">
    <div class="ep-line">
      <button id="expenseVoiceStartBtn" aria-label="Start voice entry" onclick="startExpenseVoiceCapture('expense')">Start voice</button>
      <div><strong>Voice AI fill</strong><small id="expenseVoiceStatus">Tap the mic and say what you spent</small></div>
      <button id="expenseVoiceStopBtn" class="btn btn-s btn-sm" disabled onclick="stopExpenseVoiceCapture()">Stop</button>
      <button id="expenseVoiceResetBtn" class="btn btn-g btn-sm" onclick="resetExpenseVoiceFill('expense')">Reset</button>
    </div>
    <div id="expenseVoiceTranscript" style="display:none"></div><div id="expenseVoicePreview" style="display:none"></div>
  </div>`;
  const label = context === 'trip'
    ? 'Say something like "Taxi from airport 1200 on 31 July paid by card" and we’ll fill the trip expense fields.'
    : 'Say something like "Groceries 850 today from HDFC bank" and we’ll fill the expense fields.';
  return `
    <div style="margin-bottom:14px;padding:14px;border:1px solid var(--border);border-radius:14px;background:linear-gradient(180deg,#fbfdfc 0%,#f3f9f6 100%)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-size:14px;font-weight:800;color:var(--em)">Voice AI Fill</div>
          <div style="font-size:12px;color:var(--t2);margin-top:3px">${label}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-s btn-sm" id="expenseVoiceStartBtn" onclick="startExpenseVoiceCapture('${context}')">Start Voice</button>
          <button type="button" class="btn btn-g btn-sm" id="expenseVoiceStopBtn" onclick="stopExpenseVoiceCapture()" disabled>Stop</button>
          <button type="button" class="btn btn-g btn-sm" id="expenseVoiceResetBtn" onclick="resetExpenseVoiceFill('${context}')">Reset</button>
        </div>
      </div>
      <div id="expenseVoiceStatus" style="font-size:12px;color:var(--t3);margin-top:10px">Voice capture is idle.</div>
      <div id="expenseVoiceTranscript" style="display:none;margin-top:10px;padding:10px 12px;border-radius:12px;background:#fff;border:1px solid var(--border);font-size:12px;color:var(--t2);line-height:1.45"></div>
      <div id="expenseVoicePreview" style="display:none;margin-top:10px"></div>
    </div>`;
}

function setExpenseVoiceUi({ status = '', transcript = '', recording = false, busy = false } = {}) {
  const statusEl = document.getElementById('expenseVoiceStatus');
  const transcriptEl = document.getElementById('expenseVoiceTranscript');
  const previewEl = document.getElementById('expenseVoicePreview');
  const startBtn = document.getElementById('expenseVoiceStartBtn');
  const stopBtn = document.getElementById('expenseVoiceStopBtn');
  const resetBtn = document.getElementById('expenseVoiceResetBtn');
  if (statusEl && status) statusEl.textContent = status;
  if (transcriptEl) {
    if (transcript) {
      transcriptEl.style.display = '';
      transcriptEl.textContent = transcript;
    } else {
      transcriptEl.style.display = 'none';
      transcriptEl.textContent = '';
    }
  }
  if (previewEl && (!_expenseVoiceBatch || !_expenseVoiceBatch.length)) {
    previewEl.style.display = 'none';
    previewEl.innerHTML = '';
  }
  if (startBtn) {
    startBtn.disabled = recording || busy;
    startBtn.textContent = recording ? 'Recording...' : (busy ? 'Processing...' : 'Start Voice');
  }
  if (stopBtn) stopBtn.disabled = !recording || busy;
  if (resetBtn) resetBtn.disabled = busy;
}

function clearExpenseVoiceBatch() {
  _expenseVoiceBatch = [];
  const transcriptEl = document.getElementById('expenseVoiceTranscript');
  const previewEl = document.getElementById('expenseVoicePreview');
  if (transcriptEl) {
    transcriptEl.style.display = 'none';
    transcriptEl.textContent = '';
  }
  if (previewEl) {
    previewEl.style.display = 'none';
    previewEl.innerHTML = '';
  }
  updateExpenseVoiceFormVisibility();
}

function resetExpenseVoiceFill(context = 'expense') {
  if (_expenseVoiceRecorder?.state === 'recording') _expenseVoiceIgnoreNextResult = true;
  if (_expenseVoiceRecorder?.state === 'recording') {
    try { _expenseVoiceRecorder.stop(); } catch (_err) {}
  }
  clearExpenseVoiceBatch();
  _expenseVoiceBusy = false;
  if (context === 'trip') {
    if (document.getElementById('tripExpenseDate')) document.getElementById('tripExpenseDate').value = todayStr();
    if (document.getElementById('tripExpenseDetails')) document.getElementById('tripExpenseDetails').value = '';
    if (document.getElementById('tripExpenseQty')) document.getElementById('tripExpenseQty').value = '1';
    if (document.getElementById('tripExpensePrice')) document.getElementById('tripExpensePrice').value = '';
    if (document.getElementById('tripExpenseOrigAmount')) document.getElementById('tripExpenseOrigAmount').value = '';
    if (document.getElementById('tripExpenseAmount')) document.getElementById('tripExpenseAmount').value = '';
    if (typeof tripExpenseCurrencyChanged === 'function') tripExpenseCurrencyChanged();
  } else {
    if (document.getElementById('eName')) document.getElementById('eName').value = '';
    if (document.getElementById('eCategory')) document.getElementById('eCategory').value = '';
    if (document.getElementById('eAmount')) document.getElementById('eAmount').value = '';
    if (document.getElementById('eDate')) document.getElementById('eDate').value = todayStr();
    if (document.getElementById('eExtra')) document.getElementById('eExtra').checked = false;
    if (document.getElementById('eBank')) document.getElementById('eBank').value = '';
    if (document.getElementById('ccLink')) {
      document.getElementById('ccLink').checked = false;
      if (typeof toggleCcLinkSection === 'function') toggleCcLinkSection();
    }
    if (document.getElementById('ccLinkCard')) document.getElementById('ccLinkCard').value = '';
    if (document.getElementById('ccLinkDisc')) document.getElementById('ccLinkDisc').value = '0';
    if (typeof ccLinkPreview === 'function') ccLinkPreview();
  }
  setExpenseVoiceUi({ status: 'Voice AI reset. Ready for a new recording.', transcript: '', recording: false, busy: false });
  updateExpenseVoiceFormVisibility();
}

function updateExpenseVoiceFormVisibility() {
  syncExpenseSources();
  const formSection = document.getElementById('expenseVoiceManagedFields');
  const helper = document.getElementById('expenseVoiceManagedHint');
  const shouldHide = !window._editingExpenseVoiceForm && Array.isArray(_expenseVoiceBatch) && _expenseVoiceBatch.length > 0;
  if (formSection) formSection.style.display = shouldHide ? 'none' : '';
  if (helper) helper.style.display = shouldHide ? '' : 'none';
}

function renderExpenseVoicePreview() {
  const previewEl = document.getElementById('expenseVoicePreview');
  if (!previewEl) return;
  const rows = Array.isArray(_expenseVoiceBatch) ? _expenseVoiceBatch : [];
  if (!rows.length) {
    previewEl.style.display = 'none';
    previewEl.innerHTML = '';
    return;
  }
  previewEl.style.display = '';
  previewEl.innerHTML = `
    <div style="font-size:12px;font-weight:700;color:var(--t2);margin-bottom:8px">Detected expenses</div>
    <div style="display:grid;gap:8px">
      ${rows.map((item, index) => `
        <div style="padding:10px 12px;border-radius:12px;background:#fff;border:1px solid var(--border)">
          <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
            <div style="min-width:0">
              <div style="font-size:13px;font-weight:800;color:var(--t1)">${index + 1}. ${escHtml(String(item?.item_name || item?.merchant || 'Expense'))}</div>
              <div style="font-size:11px;color:var(--t2);margin-top:4px">
                ${escHtml(String(item?.purchase_date || todayStr()))}
                ${item?.category ? ` • ${escHtml(String(item.category))}` : ''}
                ${item?.is_extra ? ' • Extra' : ' • Fair'}
              </div>
              <div style="font-size:11px;color:var(--t2);margin-top:4px">
                ${item?.card_label ? `Credit Card: ${escHtml(String(item.card_label))}` : item?.bank_label ? `Bank: ${escHtml(String(item.bank_label))}` : 'No bank/credit card selected'}
              </div>
            </div>
            <div style="font-size:14px;font-weight:800;color:var(--green);white-space:nowrap">${fmtCur(Number(item?.amount || 0))}</div>
          </div>
        </div>
      `).join('')}
    </div>`;
}

async function startExpenseVoiceCapture(context = 'expense') {
  if (_expenseVoiceBusy || _expenseVoiceRecorder?.state === 'recording') return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    toast('Voice capture is not supported in this browser', 'error');
    return;
  }
  try {
    _expenseVoiceContext = context === 'trip' ? 'trip' : 'expense';
    _expenseVoiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    _expenseVoiceChunks = [];
    _expenseVoiceRecorder = new MediaRecorder(_expenseVoiceStream);
    _expenseVoiceRecorder.ondataavailable = (event) => {
      if (event.data?.size) _expenseVoiceChunks.push(event.data);
    };
    _expenseVoiceRecorder.onerror = () => {
      setExpenseVoiceUi({ status: 'Voice capture failed. Try again.' });
      cleanupExpenseVoiceCapture();
    };
    _expenseVoiceRecorder.onstop = async () => {
      const blob = _expenseVoiceChunks.length ? new Blob(_expenseVoiceChunks, { type: _expenseVoiceRecorder?.mimeType || 'audio/webm' }) : null;
      cleanupExpenseVoiceCapture();
      if (_expenseVoiceIgnoreNextResult) {
        _expenseVoiceIgnoreNextResult = false;
        setExpenseVoiceUi({ status: 'Voice AI reset. Ready for a new recording.', transcript: '', busy: false });
        return;
      }
      if (!blob || !blob.size) {
        setExpenseVoiceUi({ status: 'No audio captured. Please try again.' });
        return;
      }
      await parseExpenseVoiceBlob(blob, _expenseVoiceContext);
    };
    _expenseVoiceRecorder.start();
    setExpenseVoiceUi({ status: 'Listening... tap Stop when done.', recording: true });
  } catch (err) {
    cleanupExpenseVoiceCapture();
    toast(err?.message || 'Could not start microphone', 'error');
    setExpenseVoiceUi({ status: 'Microphone permission is needed to use voice fill.' });
  }
}

function cleanupExpenseVoiceCapture() {
  try {
    _expenseVoiceRecorder = null;
    if (_expenseVoiceStream) {
      _expenseVoiceStream.getTracks().forEach((track) => track.stop());
    }
  } catch (_err) {}
  _expenseVoiceStream = null;
  _expenseVoiceChunks = [];
}

function stopExpenseVoiceCapture() {
  if (!_expenseVoiceRecorder || _expenseVoiceRecorder.state !== 'recording') return;
  setExpenseVoiceUi({ status: 'Processing voice note...', recording: false, busy: true });
  _expenseVoiceRecorder.stop();
}

async function parseExpenseVoiceBlob(blob, context = 'expense') {
  try {
    _expenseVoiceBusy = true;
    setExpenseVoiceUi({ status: 'Transcribing and filling fields...', busy: true });
    const fd = new FormData();
    const ext = blob.type.includes('mp4') || blob.type.includes('m4a') ? 'm4a' : 'webm';
    fd.append('file', blob, `expense-voice.${ext}`);
    if (context === 'expense' && Array.isArray(_expenseVoiceBatch) && _expenseVoiceBatch.length) {
      fd.append('current_entries', JSON.stringify(_expenseVoiceBatch));
    }
    const res = await fetch('/api/expenses/voice-prefill', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Voice parse failed with HTTP ${res.status}`);
    const transcript = String(data?.transcript || '').trim();
    const suggestions = Array.isArray(data?.suggestions) && data.suggestions.length
      ? data.suggestions
      : (data?.suggestion ? [data.suggestion] : []);
    const suggestion = suggestions[0] || null;
    if (!suggestion) throw new Error('Voice parse did not return any fields.');
    if (context === 'trip') {
      applyTripVoiceSuggestion(suggestion);
    } else {
      _expenseVoiceBatch = suggestions;
      renderExpenseVoicePreview();
    }
    setExpenseVoiceUi({
      status: _expenseVoiceBatch.length > 1
        ? `${_expenseVoiceBatch.length} voice expenses detected. Save will add all detected entries.`
        : '1 voice expense detected. Save will add it.',
      transcript: [document.getElementById('expenseVoiceTranscript')?.textContent || '', transcript || ''].filter(Boolean).join('\n'),
      busy: false,
    });
    updateExpenseVoiceFormVisibility();
    toast('Voice details added', 'success');
  } catch (err) {
    setExpenseVoiceUi({ status: err?.message || 'Could not parse this voice note.', busy: false });
    toast(err?.message || 'Could not parse this voice note.', 'error');
  } finally {
    _expenseVoiceBusy = false;
  }
}

function applyExpenseVoiceSuggestion(suggestion) {
  const itemName = String(suggestion?.item_name || suggestion?.merchant || '').trim();
  const category = String(suggestion?.category || '').trim();
  const amount = Number(suggestion?.amount || 0);
  const date = String(suggestion?.purchase_date || '').slice(0, 10);
  if (itemName && document.getElementById('eName')) document.getElementById('eName').value = itemName;
  if (category && document.getElementById('eCategory')) document.getElementById('eCategory').value = category;
  if (amount > 0 && document.getElementById('eAmount')) document.getElementById('eAmount').value = String(Math.round(amount * 100) / 100);
  if (date && document.getElementById('eDate')) document.getElementById('eDate').value = date;
  if (document.getElementById('eExtra')) document.getElementById('eExtra').checked = !!suggestion?.is_extra;
  if (document.getElementById('eBank')) {
    document.getElementById('eBank').value = suggestion?.bank_account_id ? String(suggestion.bank_account_id) : '';
  }
  if (suggestion?.card_id && document.getElementById('ccLink')) {
    document.getElementById('ccLink').checked = true;
    toggleCcLinkSection();
    if (document.getElementById('ccLinkCard')) document.getElementById('ccLinkCard').value = String(suggestion.card_id);
    if (document.getElementById('ccLinkDisc')) document.getElementById('ccLinkDisc').value = String(suggestion.card_discount_pct || 0);
    ccLinkPreview();
  } else {
    if (document.getElementById('ccLink')) {
      document.getElementById('ccLink').checked = false;
      toggleCcLinkSection();
    }
    ccLinkPreview();
  }
  syncExpenseSources();
}

function applyTripVoiceSuggestion(suggestion) {
  const details = String(suggestion?.item_name || suggestion?.merchant || '').trim();
  const amount = Number(suggestion?.amount || 0);
  const date = String(suggestion?.purchase_date || '').slice(0, 10);
  if (details && document.getElementById('tripExpenseDetails')) document.getElementById('tripExpenseDetails').value = details;
  if (date && document.getElementById('tripExpenseDate')) document.getElementById('tripExpenseDate').value = date;
  if (amount > 0) {
    if (document.getElementById('tripExpenseOrigAmount')) document.getElementById('tripExpenseOrigAmount').value = String(Math.round(amount * 100) / 100);
    if (document.getElementById('tripExpenseQty')) document.getElementById('tripExpenseQty').value = '1';
    if (document.getElementById('tripExpensePrice')) document.getElementById('tripExpensePrice').value = String(Math.round(amount * 100) / 100);
    tripExpenseCurrencyChanged();
  }
}

function _expenseCategoryAutocompleteItems() {
  return Array.from(document.querySelectorAll('#eCategoryMenu [data-category]'));
}

function showExpenseCategoryAutocomplete() {
  cancelHideExpenseCategoryAutocomplete();
  filterExpenseCategoryAutocomplete();
}

function hideExpenseCategoryAutocomplete() {
  cancelHideExpenseCategoryAutocomplete();
  const menu = document.getElementById('eCategoryMenu');
  if (menu) menu.style.display = 'none';
}

function scheduleHideExpenseCategoryAutocomplete() {
  cancelHideExpenseCategoryAutocomplete();
  _expenseCategoryHideTimer = setTimeout(() => hideExpenseCategoryAutocomplete(), 120);
}

function cancelHideExpenseCategoryAutocomplete() {
  if (_expenseCategoryHideTimer) {
    clearTimeout(_expenseCategoryHideTimer);
    _expenseCategoryHideTimer = null;
  }
}

function filterExpenseCategoryAutocomplete() {
  const input = document.getElementById('eCategory');
  const menu = document.getElementById('eCategoryMenu');
  const empty = document.getElementById('eCategoryEmpty');
  if (!input || !menu) return;
  const query = String(input.value || '').trim().toLowerCase();
  let visibleCount = 0;
  _expenseCategoryAutocompleteItems().forEach((item) => {
    const value = String(item.dataset.category || '').toLowerCase();
    const visible = !query || value.includes(query);
    item.style.display = visible ? 'block' : 'none';
    if (visible) visibleCount++;
  });
  if (empty) empty.style.display = visibleCount ? 'none' : 'block';
  menu.style.display = visibleCount || query ? 'block' : 'none';
}

function selectExpenseCategoryAutocomplete(value) {
  const input = document.getElementById('eCategory');
  if (input) input.value = value || '';
  hideExpenseCategoryAutocomplete();
}

function handleExpenseCategoryAutocompleteKeydown(event) {
  if (event?.key === 'Escape') {
    stopEvent(event);
    hideExpenseCategoryAutocomplete();
    event.target?.blur?.();
  }
}

document.addEventListener('pointerdown', (event) => {
  const wrap = event.target?.closest?.('.combo-wrap');
  if (!wrap) hideExpenseCategoryAutocomplete();
  if (!event.target?.closest?.('.expense-more-menu')) {
    document.querySelectorAll('.expense-more-menu[open]').forEach((menu) => {
      menu.removeAttribute('open');
    });
  }
}, true);

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.expense-more-menu[open]').forEach((menu) => {
    menu.removeAttribute('open');
  });
});
let friendSort = 'name';
let selectedFriend = null;
let _societiesList = [];
let _selectedSocietyId = null;
let _societyDetail = null;
let _societyMonth = currentMonthStr();
let _societiesLoading = false;
let _societyMemberFilter = 'all';
let _societyMemberSearch = '';
let _societyShowInactiveMembers = false;
let _societyTab = 'overview';
let _societyRange = 'month';
let _societyRequestFilter = 'all';
let _societyRequestSearch = '';
let _societyExpenseDraftType = 'expense';
let _societyExpenseDraftPaidById = '';
let _societyExpenseDraftForcedType = '';
let _societyMembersView = 'list';
let _societyFunctionSearch = '';
let _societyFunctionExpenseSearch = '';
let _societyFunctionContributorSearch = '';
let _societyFunctionExpandedId = null;
const DIVIDE_DRAFT_STORAGE_KEY = 'expense-lite.divide-draft.v1';
let divideItems = _loadDivideDraftItems();
let divideSelected = new Set();
let dividePaidBy = 'self';

function canAccessTab(tab) {
  if (tab === 'smartcapture') return Object.values(window.captureAvailability?.permissions || {}).some(Boolean);
  if (_userRole === 'admin') return true;
  if (tab === 'admin') return false;
  if (tab === 'ailookup') return _accessiblePages.includes(tab) && (_aiLookupAccessModes.offline || _aiLookupAccessModes.online);
  return _accessiblePages.includes(tab);
}

function canAccessFeature(featureKey) {
  if (_userRole === 'admin') return true;
  return _accessiblePages.includes(featureKey);
}

function validateFriendNameInput(name) {
  const value = String(name || '').trim().replace(/\s+/g, ' ');
  if (!value) return 'Friend name is required';
  if (value.length > 80) return 'Friend name must be 80 characters or fewer';
  if (!/^[A-Za-z0-9 ]+$/.test(value)) return 'Friend name can contain only letters, numbers, and spaces';
  return '';
}

function normalizeInputDate(value) {
  if (typeof dateOnlyFromValue === 'function') {
    const normalized = dateOnlyFromValue(value);
    if (normalized) return normalized;
  }
  if (!value) return '';
  const str = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : (str.length >= 10 ? str.slice(0, 10) : str);
}

function normalizeTxnDateValue(value) {
  return normalizeInputDate(value);
}

function repairMojibakeText(value) {
  return String(value ?? '');
}

function parseIntegerField(raw, fieldLabel, { min = null, max = null, required = false } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) {
    if (required) throw new Error(`${fieldLabel} is required`);
    return null;
  }
  if (!/^-?\d+$/.test(text)) throw new Error(`${fieldLabel} must be a whole number`);
  const value = Number(text);
  if (!Number.isInteger(value)) throw new Error(`${fieldLabel} must be a whole number`);
  if (min != null && value < min) throw new Error(`${fieldLabel} must be at least ${min}`);
  if (max != null && value > max) throw new Error(`${fieldLabel} must be at most ${max}`);
  return value;
}

function parseMoneyField(raw, fieldLabel, { min = 0, required = false } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) {
    if (required) throw new Error(`${fieldLabel} is required`);
    return null;
  }
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`Enter a valid ${fieldLabel.toLowerCase()}`);
  if (value < min) throw new Error(`${fieldLabel} must be ${min} or more`);
  return Math.round(value * 100) / 100;
}

function stopEvent(event) {
  if (!event) return;
  event.preventDefault();
  event.stopPropagation();
}

// â”€â”€â”€ INIT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
window.addEventListener('DOMContentLoaded', async () => {
  try {
    const [user, access] = await Promise.all([api('/api/auth/me'), api('/api/auth/me/access')]);
    if (user && user.display_name) {
      _currentUserId = user.id || null;
      _currentUser = user;
      window._currentUser = user;
      if (typeof setCurrencyPrefs === 'function') setCurrencyPrefs(user);
      renderUserBox();
      renderImpersonationBanner();
      if (window.AppTheme) window.AppTheme.syncFromUser(user);
    }
    if (access && !access.error) {
      _userRole = access.role || 'user';
      _accessiblePages = access.pages || ['dashboard'];
      _aiLookupAccessModes = access.ai_lookup_modes || { mode: 'none', offline: false, online: false };
      _liveSplitAccess = access.live_split || { delete_friend: false };
      window._liveSplitAccess = _liveSplitAccess;
    }
  } catch (err) {
    console.error('[app:init] startup failed', err);
  }

  // Sidebar menu (sidebar-ui.js) shows only the pages this account can open.
  if (window.SidebarUi) SidebarUi.init();
  if (canAccessTab('notifications')) {
    refreshNotificationPreferences().catch(() => {});
    refreshNotificationUnreadCount().catch(() => {});
  } else {
    updateNotificationNavBadge();
  }
  refreshApprovalBadges().catch(() => {});
  checkAppUpdateStatus().catch(() => {});
  loadTab();
  if (typeof refreshCaptureAvailability === 'function') refreshCaptureAvailability();
  // Auto-apply recurring entries for the current month (silent, runs in background)
  api('/api/recurring/apply', { method: 'POST' }).then(r => {
    if (r?.applied > 0) toast(`${r.applied} recurring entr${r.applied === 1 ? 'y' : 'ies'} applied for this month`, 'success');
  });
  // Check for trip invite in URL params
  const urlParams = new URLSearchParams(location.search);
  const inviteToken = urlParams.get('invite');
  if (inviteToken) {
    history.replaceState({}, '', '/');
    checkTripInvite(inviteToken);
  }
});

window.addEventListener('focus', () => {
  if (!canAccessTab('notifications')) return;
  refreshNotificationUnreadCount().catch(() => {});
  if (currentTab === 'notifications') loadNotifications();
});

function toggleSidebar(forceOpen) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (!sidebar || !backdrop || window.innerWidth > 768) return;
  const open = typeof forceOpen === 'boolean' ? forceOpen : !sidebar.classList.contains('open');
  sidebar.classList.toggle('open', open);
  backdrop.classList.toggle('show', open);
  document.body.classList.toggle('sidebar-open', open);
}

// Read-only view of page state for sidebar-ui.js.
window.__navState = () => ({ currentTab, _currentUser, _userRole, _notificationUnread, _approvalBadgeCounts });

function renderUserBox() {
  if (window.SidebarUi) SidebarUi.render();
  const box = document.getElementById('userBox');
  if (!box || !_currentUser) return;
  const avatar = _currentUser.avatar_url
    ? `<img src="${escHtml(_currentUser.avatar_url)}" alt="Profile" style="width:40px;height:40px;border-radius:50%;object-fit:cover;background:#fff1" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">` +
      `<div class="avatar" style="display:none;width:40px;height:40px;border-radius:50%;margin:0;background:rgba(255,255,255,0.12);color:#fff">${escHtml((_currentUser.display_name || 'U')[0].toUpperCase())}</div>`
    : `<div class="avatar" style="width:40px;height:40px;border-radius:50%;margin:0;background:rgba(255,255,255,0.12);color:#fff">${escHtml((_currentUser.display_name || 'U')[0].toUpperCase())}</div>`;

  box.innerHTML = `
    <div class="profile-mini" onclick="showProfileSettings()" style="display:flex;align-items:center;gap:10px;cursor:pointer">
      ${avatar}
      <div style="min-width:0">
        <div class="name" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(_currentUser.display_name || '')}</div>
        <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(_currentUser.email || _currentUser.username || '')}</div>
      </div>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-label="Profile settings" style="flex-shrink:0;margin-left:auto;opacity:.75"><circle cx="12" cy="12" r="3"></circle><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12a7 7 0 0 0 .1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"></path></svg>
    </div>`;
}

function renderImpersonationBanner() {
  const mount = document.getElementById('impersonationBannerMount');
  if (!mount) return;
  const state = _currentUser?.impersonation;
  if (!state?.active) {
    mount.innerHTML = '';
    return;
  }
  const viewingName = String(_currentUser?.display_name || state.target_display_name || 'this user');
  const adminName = String(state.admin_display_name || 'admin');
  mount.innerHTML = `
    <div class="impersonation-banner" role="status" aria-live="polite">
      <div class="impersonation-banner-copy">
        <div class="impersonation-banner-kicker">Admin impersonation active</div>
        <div class="impersonation-banner-title">Viewing as ${escHtml(viewingName)}</div>
        <div class="impersonation-banner-text">Changes made here affect this user account. Signed in from admin account ${escHtml(adminName)}.</div>
      </div>
      <div class="impersonation-banner-actions">
        <button class="btn btn-p btn-sm" type="button" onclick="stopImpersonation()">Return to admin</button>
      </div>
    </div>`;
}

async function refreshCurrentUser() {
  const user = await api('/api/auth/me');
  if (user) {
    _currentUser = user;
    window._currentUser = user;
    _currentUserId = user.id || null;
    if (typeof setCurrencyPrefs === 'function') setCurrencyPrefs(user);
    renderUserBox();
    renderImpersonationBanner();
  }
  return user;
}

async function stopImpersonation() {
  const result = await api('/api/auth/impersonation/stop', { method: 'POST' });
  if (!result?.success) {
    toast(result?.error || 'Could not return to the admin account', 'error');
    return;
  }
  window.location.href = result.redirect || '/';
}

function getAppUpdateDismissKey(version) {
  return `app-update-dismissed:${String(version || '').trim()}`;
}

function isAppUpdateDismissed(version) {
  try {
    return !!version && localStorage.getItem(getAppUpdateDismissKey(version)) === '1';
  } catch (_err) {
    return false;
  }
}

function dismissAppUpdate(version) {
  try {
    if (version) localStorage.setItem(getAppUpdateDismissKey(version), '1');
  } catch (_err) {}
}

function hideAppUpdateBanner() {
  const mount = document.getElementById('appUpdateBannerMount');
  if (mount) mount.innerHTML = '';
}

function showAppUpdateBanner(info) {
  const mount = document.getElementById('appUpdateBannerMount');
  if (!mount) return;
  const platform = String(info?.platform || '').trim().toLowerCase();
  const platformLabel = platform === 'ios' ? 'iPhone' : 'Android';
  const storeLabel = platform === 'ios' ? 'App Store' : 'Google Play';
  const latestVersion = String(info?.latest_version || '').trim();
  const currentVersion = String(info?.current_version || '').trim();
  const storeUrl = String(info?.store_url || '').trim();
  const force = !!info?.force;
  const defaultMessage = currentVersion
    ? `Version ${latestVersion} is now live on ${storeLabel}. You are currently using v${currentVersion}.`
    : `Version ${latestVersion} is now live on ${storeLabel}.`;
  const bodyText = String(info?.message || '').trim() || defaultMessage;

  mount.innerHTML = `
    <div class="app-update-banner" role="status" aria-live="polite">
      <div class="app-update-banner-copy">
        <div class="app-update-banner-kicker">${escHtml(platformLabel)} update</div>
        <div class="app-update-banner-title">New app version available</div>
        <div class="app-update-banner-text">${escHtml(bodyText)}</div>
      </div>
      <div class="app-update-banner-actions">
        <button class="btn btn-p btn-sm" type="button" id="appUpdateNowBtn">Update now</button>
        ${force ? '' : '<button class="btn btn-g btn-sm" type="button" id="appUpdateLaterBtn">Later</button>'}
      </div>
    </div>`;

  const updateBtn = document.getElementById('appUpdateNowBtn');
  if (updateBtn) {
    updateBtn.addEventListener('click', () => {
      if (storeUrl) window.open(storeUrl, '_blank', 'noopener');
    });
  }
  if (!force) {
    const laterBtn = document.getElementById('appUpdateLaterBtn');
    if (laterBtn) {
      laterBtn.addEventListener('click', () => {
        dismissAppUpdate(`${platform}:${latestVersion}`);
        hideAppUpdateBanner();
      });
    }
  }
}

async function checkAppUpdateStatus() {
  const result = await api('/api/app-update-status');
  const candidates = [
    result?.android ? { ...result.android, platform: 'android' } : null,
    result?.ios ? { ...result.ios, platform: 'ios' } : null,
  ].filter(Boolean);
  const active = candidates.find((item) => item.enabled && item.update_available && item.latest_version) || null;
  _appUpdateStatus = active;
  if (!active) {
    hideAppUpdateBanner();
    return null;
  }
  if (!active.force && isAppUpdateDismissed(`${active.platform}:${active.latest_version}`)) {
    hideAppUpdateBanner();
    return active;
  }
  showAppUpdateBanner(active);
  return active;
}

// Profile settings pop-up lives in profile-ui.js (showProfileSettings, saveProfileSettings,
// device/session logout, WhatsApp opt-in, account deletion).

async function switchTab(tab) {
  if (!canAccessTab(tab)) {
    toast('You do not have access to this page. Please upgrade your plan.', 'error');
    return;
  }
  if (currentTab === 'videos' && tab !== 'videos') {
    if (typeof window.flushVideoPlaybackProgressWithTimeout === 'function') {
      try { await window.flushVideoPlaybackProgressWithTimeout(1200); } catch (_err) {}
    } else if (typeof window.flushVideoPlaybackProgress === 'function') {
      try { await window.flushVideoPlaybackProgress(); } catch (_err) {}
    }
  }
  currentTab = tab;
  selectedFriend = null;
  if (window.innerWidth <= 768) toggleSidebar(false);
  loadTab();
  refreshApprovalBadges();
}

function ensureTenantsScript() {
  if (typeof loadTenantsPage === 'function') return Promise.resolve();
  if (_tenantsScriptPromise) return _tenantsScriptPromise;
  _tenantsScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-app-script="tenants"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Could not load tenants script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = '/js/tenants.js?v=20261230all';
    script.async = false;
    script.dataset.appScript = 'tenants';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load tenants script.'));
    document.body.appendChild(script);
  }).catch((error) => {
    _tenantsScriptPromise = null;
    throw error;
  });
  return _tenantsScriptPromise;
}

window.addEventListener('resize', () => {
  if (window.innerWidth > 768) {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    if (sidebar) sidebar.classList.remove('open');
    if (backdrop) backdrop.classList.remove('show');
    document.body.classList.remove('sidebar-open');
  }
});

function loadTab() {
  if (window.SidebarUi) SidebarUi.setActive(currentTab);
  if (typeof window.analyticsTrackScreen === 'function') {
    window.analyticsTrackScreen(`tab_${currentTab}`, { screen_class: 'app_tab' });
  }
  if (currentTab === 'dashboard') loadDashboard();
  else if (currentTab === 'expenses') loadExpenses();
  else if (currentTab === 'smartcapture') loadTransactionCapture();
  else if (currentTab === 'friends') selectedFriend ? loadFriendDetail() : loadFriends();
  else if (currentTab === 'divide') loadDivide();
  else if (currentTab === 'livesplit') {
    if (typeof loadLiveSplit === 'function') loadLiveSplit();
    else loadDivide();
  }
  else if (currentTab === 'petroldivide') {
    if (typeof loadPetrolDivide === 'function') loadPetrolDivide();
    else if (typeof loadLiveSplit === 'function') loadLiveSplit();
    else {
      console.error('[petroldivide] loader missing');
      toast('Divide Petrol script not loaded. Please hard refresh.', 'error');
    }
  }
  else if (currentTab === 'emi') loadEMI();
  else if (currentTab === 'reports') loadReports();
  else if (currentTab === 'trips') loadTrips();
  else if (currentTab === 'videos') {
    if (typeof loadVideosPage === 'function') loadVideosPage();
    else toast('Videos page is not loaded. Please refresh.', 'error');
  }
  else if (currentTab === 'emitracker') loadEmiTracker();
  else if (currentTab === 'friendemis') loadFriendEmiTracker();
  else if (currentTab === 'creditcards') loadCreditCards();
  else if (currentTab === 'banks') loadBankAccounts();
  else if (currentTab === 'planner') loadPlanner();
  else if (currentTab === 'societies') loadSocieties();
  else if (currentTab === 'tenants') {
    ensureTenantsScript()
      .then(() => {
        if (typeof loadTenantsPage === 'function') loadTenantsPage();
        else toast('Tenants page is not loaded. Please refresh.', 'error');
      })
      .catch((error) => {
        console.error('[tenants] script load failed', error);
        toast('Tenants page could not be loaded. Please refresh.', 'error');
      });
  }
  else if (currentTab === 'schoolkids') loadSchoolKids();
  else if (currentTab === 'tracker') loadTracker();
  else if (currentTab === 'habittracker') loadHabitTracker();
  else if (currentTab === 'recurring') loadRecurring();
  else if (currentTab === 'ailookup') loadAiLookup();
  else if (currentTab === 'notifications') loadNotifications();
  else if (currentTab === 'admin') loadAdmin();
}

function updateNotificationNavBadge() {
  if (window.SidebarUi) SidebarUi.renderCounts();
  const badge = document.getElementById('notifUnreadBadge');
  if (!badge) return;
  const unread = Math.max(0, Number(_notificationUnread || 0));
  if (!unread) {
    badge.style.display = 'none';
    badge.textContent = '';
    return;
  }
  badge.style.display = 'inline-flex';
  badge.textContent = unread > 99 ? '99+' : String(unread);
}

function updateApprovalBadgeElement(elementId, count) {
  const badge = document.getElementById(elementId);
  if (!badge) return;
  const normalized = Math.max(0, Number(count || 0));
  if (!normalized) {
    badge.style.display = 'none';
    badge.textContent = '';
    return;
  }
  badge.style.display = 'inline-flex';
  badge.textContent = normalized > 99 ? '99+' : String(normalized);
}

function renderApprovalBadges() {
  if (window.SidebarUi) SidebarUi.renderCounts();
  updateApprovalBadgeElement('societiesApprovalBadge', _approvalBadgeCounts?.societies || 0);
  updateApprovalBadgeElement('tenantsApprovalBadge', _approvalBadgeCounts?.tenants || 0);
}

async function refreshApprovalBadges(force = false) {
  const cacheAgeMs = 30000;
  if (!force && _approvalBadgeLoadedAt && (Date.now() - _approvalBadgeLoadedAt) < cacheAgeMs) {
    renderApprovalBadges();
    return _approvalBadgeCounts;
  }
  if (_approvalBadgeLoadingPromise) return _approvalBadgeLoadingPromise;
  _approvalBadgeLoadingPromise = (async () => {
    try {
      const result = await api('/api/approval-badges');
      if (!result?.error) {
        _approvalBadgeCounts = {
          societies: Number(result?.societies || 0),
          tenants: Number(result?.tenants || 0),
          total: Number(result?.total || 0),
        };
        _approvalBadgeLoadedAt = Date.now();
        renderApprovalBadges();
      }
    } catch (err) {
      console.error('refreshApprovalBadges failed', err);
    } finally {
      _approvalBadgeLoadingPromise = null;
    }
    return _approvalBadgeCounts;
  })();
  return _approvalBadgeLoadingPromise;
}

async function refreshNotificationUnreadCount() {
  if (!canAccessTab('notifications')) return 0;
  const result = await api('/api/notifications/unread-count');
  if (result?.error) return _notificationUnread;
  _notificationUnread = Math.max(0, Number(result?.unread || 0));
  updateNotificationNavBadge();
  if (currentTab === 'notifications' && typeof ntfSyncUnread === 'function') ntfSyncUnread(_notificationUnread);
  return _notificationUnread;
}

async function refreshNotificationPreferences() {
  if (!canAccessTab('notifications')) return _notificationPreferences;
  _notificationPrefsLoading = true;
  const result = await api('/api/notifications/preferences');
  _notificationPrefsLoading = false;
  if (result?.error) return _notificationPreferences;
  _notificationPreferences = result?.preferences || { push_enabled: true };
  if (currentTab === 'notifications' && typeof ntfSyncPrefs === 'function') ntfSyncPrefs(_notificationPreferences);
  return _notificationPreferences;
}

function getNotificationTargetTab(item) {
  const screen = String(item?.target_screen || '').trim().toLowerCase();
  if (!screen) return '';
  const map = {
    dashboard: 'dashboard',
    expenses: 'expenses',
    friends: 'friends',
    divide: 'divide',
    livesplit: 'livesplit',
    trips: 'trips',
    videos: 'videos',
    reports: 'reports',
    planner: 'planner',
    societies: 'societies',
    tenants: 'tenants',
    schoolkids: 'schoolkids',
    tracker: 'tracker',
    recurring: 'recurring',
    emitracker: 'emitracker',
    creditcards: 'creditcards',
    banks: 'banks',
    notifications: 'notifications',
  };
  return map[screen] || '';
}

// The Notifications page lives in notifications-ui.js (loadNotifications). This keeps the nav badge in step.
function setNotificationUnread(count) {
  _notificationUnread = Math.max(0, Number(count || 0));
  updateNotificationNavBadge();
}

async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login';
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// EXPENSES
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
function expenseBankName(bank) {
  return [bank.bank_name, bank.account_name].filter(Boolean).join(' - ');
}

function renderExpenseBankBalances(accounts) {
  if (!accounts.length) return '';
  return `<section class="expense-bank-balances" aria-labelledby="expenseBankBalanceTitle">
    <h3 id="expenseBankBalanceTitle" class="expense-filter-label">Bank balances</h3>
    <ul>${accounts.map(bank => `<li><span>${escHtml(expenseBankName(bank))}</span><strong>${escHtml(fmtCur(bank.balance))}</strong></li>`).join('')}</ul>
  </section>`;
}

let expenseBankRequestId = 0;
async function refreshExpenseBanks() {
  const requestId = ++expenseBankRequestId;
  const data = await api('/api/banks');
  if (requestId !== expenseBankRequestId || !Array.isArray(data?.accounts)) return;
  _bankAccounts = data.accounts;
  const balances = document.getElementById('expenseBankBalances');
  if (balances) balances.innerHTML = renderExpenseBankBalances(_bankAccounts);
}

function expenseBankOptionsHtml(selectedId, placeholder) {
  return `<option value="">${escHtml(placeholder)}</option>${_bankAccounts.map(bank => {
    const name = expenseBankName(bank);
    const label = `${name}${bank.is_default ? ' (Default)' : ''} · ${fmtCur(bank.balance)}`;
    return `<option value="${Number(bank.id)}" ${String(selectedId ?? '') === String(bank.id) ? 'selected' : ''}>${escHtml(label)}</option>`;
  }).join('')}`;
}

async function loadExpenses() {
  const f = expFilters;
  const request = {};
  loadExpenses.request = request;
  let qs = f.year !== null ? `?year=${f.year}` : '?year=all';
  if (f.month !== null && f.year !== null) qs += `&month=${f.month + 1}`;

  const bankAccountsRequest = refreshExpenseBanks();
  const yearsRequest = api('/api/reports/years').catch(() => null);
  if (!_ccCards.length) {
    try {
      const cardsData = await api('/api/cc/cards');
      if (cardsData?.cards) _ccCards = cardsData.cards;
    } catch (_) {}
  }

  const data = await api('/api/expenses' + qs);
  if (!data || request !== loadExpenses.request) return;
  const yearRows = await yearsRequest;
  if (Array.isArray(yearRows?.rows)) loadExpenses.dataYears = yearRows.rows.map((row) => Number(row.year)).filter(Boolean);
  if (data.error || !Array.isArray(data.expenses)) {
    document.getElementById('main').innerHTML = `<div class="tab-content"><div class="card" style="padding:24px"><h3>Could not load expenses</h3><p>${escHtml(data.error || 'Please try again.')}</p><button class="btn btn-p" onclick="loadExpenses()">Retry</button></div></div>`;
    return;
  }
  if (!_expenseCategories.length) {
    try { await loadExpenseCategories(); } catch (_) {}
  }

  const period=data.expenses.filter(e=>f.month===null || Number(e.purchase_date.slice(5,7))===f.month+1);
  const yearData = f.month===null || f.year===null ? data : await api(`/api/expenses?year=${f.year}`);
  let list=period.slice();
  if (getShowExpensePageIncomeHistoryPreference() && f.spendType==='all') {
    try {
      await bankAccountsRequest;
      const income=await ensureExpenseIncomeHistoryLoaded(true);
      list.push(...income.filter(e=>(f.year===null || Number(e.purchase_date.slice(0,4))===f.year) &&
        (f.month===null || Number(e.purchase_date.slice(5,7))===f.month+1)));
    } catch (_) {}
  }
  if (request!==loadExpenses.request) return;
  const accountKey=e=>e.card_id?'card-'+e.card_id:e.bank_account_id?'bank-'+e.bank_account_id:expenseSourceLabel(e)||'cash';
  const accounts=new Map(list.map(e=>[accountKey(e),expenseSourceLabel(e)||'Cash / not recorded']));
  if(f.account && !accounts.has(f.account)) accounts.set(f.account,f.accountLabel||f.account);
  if(f.account) f.accountLabel=accounts.get(f.account);
  const query=String(f.search||'').trim().toLowerCase();
  list=list.filter(e=>(!f.account||accountKey(e)===f.account) &&
    (f.spendType==='all'||(e.is_extra?'extra':'fair')===f.spendType) &&
    (!query||[e.item_name,e.category,e.subcategory,expenseSourceLabel(e)].some(v=>String(v||'').toLowerCase().includes(query))));
  _expenseCache = list.slice();
  list.sort((a, b) => {
    let va, vb;
    if (f.sortField === 'date') { va = a.purchase_date; vb = b.purchase_date; }
    else if (f.sortField === 'amount') { va = Number(a.amount); vb = Number(b.amount); }
    else { va = a.item_name.toLowerCase(); vb = b.item_name.toLowerCase(); }
    if (va === vb) {
      if (f.sortField === 'date') return (Number(b.id) || 0) - (Number(a.id) || 0);
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    }
    return f.sortDir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
  });

  // Monthly chart data (fetch all for year)
  const monthly = Array(12).fill(0);
  (yearData?.expenses || period).forEach(e => { monthly[Number(e.purchase_date.slice(5,7))-1] += Number(e.amount); });
  const maxM = Math.max(...monthly, 1);

  // Pagination
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / f.pageSize));
  f.page = Math.min(f.page, totalPages);
  const pageStart = (f.page - 1) * f.pageSize;
  const pageList = list.slice(pageStart, pageStart + f.pageSize);
  const expenseDay = (value) => {
    const [y,m,d] = value.split('-').map(Number);
    return new Date(y,m-1,d);
  };
  const yesterday = expenseDay(todayStr());
  yesterday.setDate(yesterday.getDate()-1);
  const days = new Map();
  for (const row of list) {
    const key = row.purchase_date.slice(0,10);
    const group = days.get(key) || {count:0, spent:0, income:0};
    group.count++;
    group[row.is_income_history?'income':'spent'] += Number(row.amount);
    days.set(key,group);
  }
  const groupedExpenseRows = pageList.map((e,i)=>{
    const date=e.purchase_date.slice(0,10);
    const group=days.get(date);
    const dt=expenseDay(date);
    const relative=date===todayStr()?'Today':date===dateOnlyFromDate(yesterday)?'Yesterday':'';
    const weekday=dt.toLocaleDateString('en',{weekday:'short'});
    const context=[f.month===null?MONTHS[dt.getMonth()]:'',f.year===null?date.slice(0,4):''].filter(Boolean).join(' ');
    const heading=f.sortField==='date' && date!==pageList[i-1]?.purchase_date.slice(0,10);
    const category=expenseCategoryDisplayText(e.category,e.subcategory);
    const income=e.is_income_history;
    const source=expenseSourceLabel(e).replace(/^(Credit Card|Bank): /,'');
    const kind=income?'Income':e.is_extra?'Extra':'Fair';
    const initials=(e.category || (income?'IN':'··')).slice(0,2).toUpperCase();
    const tone=['#b95337','#20675c','#525eb4','#a17728','#934e99'][initials.charCodeAt(0)%5];
    return `${heading?`<div class="ex-day">
      <time datetime="${date}" title="${fmtDate(date)}">${date.slice(8)}</time>
      <span class="ex-weekday">${weekday}${context?' · '+context:''}</span>
      ${relative?`<span class="ex-relative">${relative}</span>`:''}
      <strong>${fmtCur(group.spent)}</strong>
      ${group.income?`<strong class="ex-credit">+${fmtCur(group.income)}</strong>`:''}
      <small>${group.count} ${group.count===1?'entry':'entries'}</small><i></i>
    </div>`:''}
    <div class="ex-row">
      <span class="ex-tile" style="${income||category?'background:'+tone+';color:white':''}">${escHtml(initials)}</span>
      <div class="ex-info"><b>${escHtml(e.item_name)}</b><div>
        ${f.sortField!=='date'?escHtml(fmtDate(date)):''}
        ${category?escHtml(category):income?'':`<button onclick="showExpenseForm(${Number(e.id)},'category')">+ Category</button>`}
        ${source?`<span class="ex-source ${e.card_id?'card-source':''}">${escHtml(source)}</span>`:''}
      </div></div>
      <span class="ex-kind ${kind}">${kind}</span>
      <strong class="ex-value ${kind}">${income?'+':''}${fmtCur(e.amount)}</strong>
      <div class="ex-edit">${income?'':`<button title="Edit expense" aria-label="Edit ${escHtml(e.item_name)}" onclick="showExpenseForm(${Number(e.id)})">✎</button><button title="Delete expense" aria-label="Delete ${escHtml(e.item_name)}" onclick="deleteExpense(${Number(e.id)})">×</button>`}</div>
    </div>`;
  });
  const sumSpent=rows=>rows.reduce((sum,e)=>sum+(e.is_income_history?0:Number(e.amount)),0);
  const spent=sumSpent(period);
  const extra=sumSpent(period.filter(e=>e.is_extra));
  const periodLabel=[f.month===null?'':new Date(2000,f.month,1).toLocaleString('en',{month:'long'}),f.year??'all years'].join(' ').trim();
  const monthAction=i=>`expFilters.month=${i};expFilters.page=1;loadExpenses()`;

  // Save search focus state before re-render
  const searchFocused = document.activeElement?.id === 'expSearch';
  const searchCursor = searchFocused ? document.getElementById('expSearch')?.selectionStart : null;

  const expenseMoreItems = [
    canAccessFeature('expense_scan') ? `<button class="expense-more-item" onclick="showExpenseScanModal()">Scan Image</button>` : '',
    `<button class="expense-more-item" onclick="showExpenseCategoriesManager()">Manage Categories</button>`,
    `<button class="expense-more-item" onclick="showImportForm()">Import CSV</button>`,
    `<button class="expense-more-item" onclick="showExcelImport()">Import Excel</button>`,
  ].filter(Boolean).join('');

  document.getElementById('main').innerHTML = `
    <div class="tab-content ex-page">
      <section class="ex-hero" aria-label="Expenses">
        <div class="ex-top">
          <div class="ex-total"><h1>Spent in ${periodLabel}</h1><strong>${fmtCur(spent)}</strong><em>${escHtml(amountWords(spent))}</em></div>
          <div class="ex-count"><b>${period.length}</b>entries</div>
          <div class="ex-buttons">
            <details class="expense-more-menu"><summary>More ▾</summary><div class="expense-more-popover">${expenseMoreItems}</div></details>
            <button onclick="showExpenseForm(null,'income')">+ Income</button>
            <button onclick="showExpenseForm()">＋ Add expense</button>
          </div>
        </div>
        <div class="ex-chart">${monthly.map((v,i)=>`<button class="${i===f.month?'active':''}" title="${MONTHS[i]} · ${fmtCur(v)}" aria-label="${MONTHS[i]} ${fmtCur(v)}" onclick="${monthAction(i===f.month?'null':i)}"><i style="height:${Math.max(3,v/maxM*28)}px"></i>${MONTHS[i][0]}</button>`).join('')}</div>
        <div class="ex-bottom"><span>Fair <b>${fmtCur(spent-extra)}</b></span><span>Extra <b>${fmtCur(extra)}</b></span>
          <div id="expenseBankBalances">${renderExpenseBankBalances(_bankAccounts)}</div>
        </div>
      </section>
      <section class="ex-controls" aria-label="Expense filters">
        <div><select aria-label="Year" onchange="expFilters.year=Number(this.value)||null;expFilters.page=1;loadExpenses()">
          <option value="">All years</option>${getYears(loadExpenses.dataYears).map(y=>`<option ${f.year===y?'selected':''}>${y}</option>`).join('')}</select>
          <select class="ex-month-select" aria-label="Month" onchange="expFilters.month=this.value===''?null:Number(this.value);expFilters.page=1;loadExpenses()">
            <option value="">All months</option>${MONTHS.map((m,i)=>`<option value="${i}" ${f.month===i?'selected':''}>${m}</option>`).join('')}
          </select>
          <div class="ex-tabs ex-months">${['All',...MONTHS].map((m,i)=>`<button aria-pressed="${f.month===(i?i-1:null)}" onclick="${monthAction(i?i-1:'null')}">${m}</button>`).join('')}</div>
        </div>
        <div><input type="search" id="expSearch" placeholder="Search item, category or account" aria-label="Search expenses" value="${escHtml(f.search)}" oninput="expFilters.search=this.value;expFilters.page=1;loadExpenses()">
          <div class="ex-tabs">${['All','Fair','Extra'].map(t=>`<button aria-pressed="${f.spendType===t.toLowerCase()}" onclick="expFilters.spendType='${t.toLowerCase()}';expFilters.page=1;loadExpenses()">${t}</button>`).join('')}</div>
          <select aria-label="Account" onchange="expFilters.account=this.value;expFilters.page=1;loadExpenses()">
            <option value="">All accounts</option>${Array.from(accounts,([key,label])=>`<option value="${escHtml(key)}" ${key===f.account?'selected':''}>${escHtml(label)}</option>`).join('')}
          </select>
          <button onclick="showExpenseCategoriesManager()">Categories</button>
        </div>
      </section>
      <section class="ex-list">
        <header><span><b>${total} ${total===1?'entry':'entries'}</b> shown · ${fmtCur(sumSpent(list))}</span>
          <select aria-label="Sort expenses" onchange="[expFilters.sortField,expFilters.sortDir]=this.value.split('-');expFilters.page=1;loadExpenses()">
          ${Object.entries({'date-desc':'Newest first ↓','date-asc':'Oldest first ↑','amount-desc':'Highest first','amount-asc':'Lowest first','name-asc':'Item A–Z','name-desc':'Item Z–A'}).map(([key,label])=>`<option value="${key}" ${key===f.sortField+'-'+f.sortDir?'selected':''}>${label}</option>`).join('')}</select>
        </header>
        ${groupedExpenseRows.join('')||'<p>No entries match these filters.</p>'}
      </section>

      ${totalPages > 1 ? `
      <div class="pagination">
        <button class="pg-btn" ${f.page <= 1 ? 'disabled' : ''} onclick="expFilters.page=${f.page-1};loadExpenses()">&larr; Prev</button>
        <div class="pg-info">
          <span class="pg-range">${pageStart+1}&ndash;${Math.min(pageStart+f.pageSize, total)} of ${total}</span>
          <div class="pg-pages">
            ${paginationPages(f.page, totalPages).map(p => p === '...'
              ? `<span class="pg-ellipsis">...</span>`
              : `<button class="pg-num ${p===f.page?'active':''}" onclick="expFilters.page=${p};loadExpenses()">${p}</button>`
            ).join('')}
          </div>
        </div>
        <button class="pg-btn" ${f.page >= totalPages ? 'disabled' : ''} onclick="expFilters.page=${f.page+1};loadExpenses()">Next &rarr;</button>
      </div>` : `<div style="font-size:12px;color:var(--t3);text-align:center;padding:10px 0">${total} item${total!==1?'s':''}</div>`}
    </div>`;

  const months = document.querySelector('.ex-months');
  if (months) months.scrollLeft = months.querySelector('[aria-pressed=true]')?.offsetLeft - months.clientWidth/2 + 20;
  // Restore search focus after re-render
  if (searchFocused) {
    const el = document.getElementById('expSearch');
    if (el) { el.focus(); if (searchCursor !== null) el.setSelectionRange(searchCursor, searchCursor); }
  }
}

function paginationPages(current, total) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  const pages = [];
  if (current <= 4) {
    pages.push(1, 2, 3, 4, 5, '...', total);
  } else if (current >= total - 3) {
    pages.push(1, '...', total-4, total-3, total-2, total-1, total);
  } else {
    pages.push(1, '...', current-1, current, current+1, '...', total);
  }
  return pages;
}

function toggleExpSort(field) {
  if (expFilters.sortField === field) expFilters.sortDir = expFilters.sortDir === 'asc' ? 'desc' : 'asc';
  else { expFilters.sortField = field; expFilters.sortDir = 'desc'; }
  expFilters.page = 1;
  loadExpenses();
}

function _findExpenseById(id) {
  return _expenseCache.find((expense) => String(expense.id) === String(id)) || null;
}

function expensePopup(title, subtitle, mark, html, variant='') {
  openModal(`<span class="ep-mark">${mark}</span><span><b>${title}</b><small>${subtitle}</small></span>`,html);
  const modal=document.getElementById('modalContent');
  modal.classList.add('ep-popup');
  if(variant) modal.classList.add(variant);
  modal.querySelector('.modal-head button:last-child')?.setAttribute('aria-label','Close');
}

function expenseSources(income=false) {
  const tile=(type,id,name,hint)=>`<button type="button" data-source="${type}" value="${Number(id)}" onclick="chooseExpenseSource(this)">
    <i></i><span>${escHtml(name)}<small>${escHtml(hint)}</small></span></button>`;
  return `<div class="ep-sources">${income?'':tile('cash',0,'Cash / not recorded','')}
    ${_bankAccounts.map(bank=>tile(income?'income':'bank',bank.id,expenseBankName(bank),fmtCur(bank.balance))).join('')}
    ${income?'':_ccCards.map(card=>tile('card',card.id,[card.card_name,card.last4].filter(Boolean).join(' · '),'Credit card')).join('')}
    ${income&&!_bankAccounts.length?'Add a bank account first.':''}</div>`;
}

function syncExpenseSources() {
  const bank=document.getElementById('eBank')?.value;
  const card=document.getElementById('ccLink')?.checked && document.getElementById('ccLinkCard')?.value;
  const selected={cash:!bank&&!card?'0':null,bank,card,income:document.getElementById('eIncomeBank')?.value};
  document.querySelectorAll('.ep-sources button').forEach(b=>b.setAttribute('aria-pressed',String(selected[b.dataset.source]===b.value)));
}

function chooseExpenseSource(button) {
  const type=button.dataset.source;
  if(type==='income'){
    document.getElementById('eIncomeBank').value=button.value;
    updateIncomeBankPreview();
  } else {
    document.getElementById('eBank').value=type==='bank'?button.value:'';
    const link=document.getElementById('ccLink');
    if(link){
      const card=document.getElementById('ccLinkCard');
      const changed=!link.checked || card.value!==button.value;
      link.checked=type==='card';
      if(link.checked && changed){card.value=button.value;ccLinkCardChanged();}
      toggleCcLinkSection();
    }
  }
  syncExpenseSources();
}

function expenseDateField(id,value,previous) {
  return `<div class="ep-date"><input class="fi" aria-label="Transaction date" type="date" id="${id}" value="${value}">
    <button onclick="document.getElementById('${id}').value=todayStr()">Today</button>
    <button onclick="document.getElementById('${id}').value='${dateOnlyFromDate(previous)}'">Yesterday</button></div>`;
}

async function showExpenseForm(id, mode = 'expense') {
  cleanupExpenseVoiceCapture();
  _expenseVoiceBusy = false;
  _expenseVoiceBatch = [];
  window._editingExpenseVoiceForm = !!id;
  let e = { item_name: '', category: '', subcategory: '', amount: '', purchase_date: todayStr(), is_extra: false, bank_account_id: null };
  if (id) {
    const cached = _findExpenseById(id);
    if (cached) e = { ...e, ...cached };
    const detail = await api(`/api/expenses/${id}`);
    if (detail?.expense) e = { ...e, ...detail.expense };
  }
  _activeExpenseForm = { ...e, id: id || null };
  _editingExpCcTxnId = null;
  _editingExpCcLink = null;
  await getCcCardsForForm();
  if (!_expenseCategories.length) {
    try { await loadExpenseCategories(); } catch (_) {}
  }
  await refreshExpenseBanks();
  let existingCcLink = null;
  if (id) {
    const ccData = await api(`/api/cc/txns/by-source?source=expense&source_id=${id}`);
    if (ccData?.txn) {
      existingCcLink = ccData.txn;
      _editingExpCcTxnId = ccData.txn.id;
      _editingExpCcLink = ccData.txn;
    }
  }
  window._expenseEntryMode = id ? 'expense' : 'expense';
  const bankOpts = expenseBankOptionsHtml(e.bank_account_id, '-- Do not deduct from bank --');
  const incomeDefaultBank = _bankAccounts.find((a) => a.is_default) || _bankAccounts[0] || null;
  const incomeBankOpts = expenseBankOptionsHtml(incomeDefaultBank?.id, '-- Select bank account --');
  const previous = new Date(todayStr()+'T12:00:00');
  previous.setDate(previous.getDate()-1);
  expensePopup(id ? 'Edit expense' : 'Add expense','Track what you spent','−', `
    ${id ? '' : `
      <div class="expense-mode-tabs" role="tablist" aria-label="Expense entry mode">
        <button type="button" class="expense-mode-tab active" id="expenseModeExpense" onclick="setExpenseEntryMode('expense')" role="tab" aria-selected="true">Expense</button>
        <button type="button" class="expense-mode-tab" id="expenseModeIncome" onclick="setExpenseEntryMode('income')" role="tab" aria-selected="false">Income</button>
      </div>
    `}
    <div id="expenseFormExpenseSection">
    ${renderExpenseVoiceCard('expense')}
    <div id="expenseVoiceManagedHint" style="display:none;margin-bottom:14px;padding:12px 14px;border-radius:14px;background:var(--green-l);color:var(--em);font-size:12px;font-weight:700">Voice expenses are ready below. Save will add every detected row. Click Reset to clear this list and return to manual entry.</div>
    <div id="expenseVoiceManagedFields">
    <div class="fg">
      <label class="fl">Amount<input class="fi" type="number" step="0.01" id="eAmount" value="${e.amount}" placeholder="0.00" oninput="ccLinkPreview()"></label>
      <label class="fl">Item<input class="fi" id="eName" value="${escHtml(e.item_name || '')}" placeholder="e.g. Groceries, Petrol" autofocus></label>
      <div class="full ep-line">
        ${expenseDateField('eDate',normalizeInputDate(e.purchase_date)||todayStr(),previous)}
        <div class="ep-type"><input hidden type="checkbox" id="eExtra" ${e.is_extra?'checked':''}>
          <button onclick="document.getElementById('eExtra').checked=false">Fair</button><button onclick="document.getElementById('eExtra').checked=true">Extra</button>
        </div>
      </div>
      <div class="fl full">Category
        <div class="ex-choice" id="ex-categories">${_expenseCategories.slice(0,10).map((cat,i)=>`<button value="${escHtml(cat)}" onclick="pickExpenseCategory(this.value,'',true)"><b style="background:${['#b45638','#9250a0','#3259b6','#27796c','#ae690a'][i%5]}">${escHtml(cat.slice(0,2).toUpperCase())}</b>${escHtml(cat)}</button>`).join('')}</div>
        ${renderExpenseCategoryPickerField(e.category || '', e.subcategory || '')}
      </div>
      <div class="fl full">Paid from<select hidden id="eBank">${bankOpts}</select>${expenseSources()}</div>
    </div>
    ${ccFormSection(existingCcLink)}
    </div>
    </div>
    ${id ? '' : `
        <div id="expenseFormIncomeSection" style="display:none">
          <div class="fg">
            <label class="fl">Amount<input class="fi" type="number" min="0" step="0.01" id="eIncomeAmount" placeholder="0.00" oninput="updateIncomeBankPreview()"></label>
            <label class="fl">Source<input class="fi" id="eIncomeSource" maxlength="80" placeholder="e.g. Salary, Interest"></label>
            <div class="full">${expenseDateField('eIncomeDate',bankTopUpToday(),previous)}</div>
            <div class="fl full">Category<div class="ex-choice ep-income-types">
              ${['Salary','Interest','Refund','Rent','Other'].map((cat,i)=>`<button onclick="this.parentElement.querySelectorAll('button').forEach(b=>b.classList.toggle('chosen',b===this&&!b.classList.contains('chosen')))" value="${cat}"><b style="background:${['#236746','#3681ad','#5756bc','#9253a5','#bc552c'][i]}">${cat.slice(0,2).toUpperCase()}</b>${cat}</button>`).join('')}
            </div></div>
            <div class="fl full">Received into<select hidden id="eIncomeBank">${incomeBankOpts}</select>${expenseSources(true)}</div>
            <div id="eIncomeBankCard" class="income-balance-card">
              <div class="income-balance-label">Current balance</div>
              <div id="eIncomeCurrentBalance" class="income-balance-value"></div>
              <div id="eIncomeMinBalance" class="income-balance-note"></div>
            </div>
            <div id="eIncomePreviewCard" class="income-preview-card">
              <div class="income-balance-label">Updated balance</div>
              <div id="eIncomeNextBalance" class="income-balance-value"></div>
            </div>
            <label class="fl full">Note<input class="fi" id="eIncomeNote" maxlength="160" placeholder="Optional"></label>
          </div>
        </div>
    `}
    <div class="fa">
      <button class="btn btn-p" id="exSave" onclick="saveExpense(${id||'null'})">${id?'Save changes':'Add expense'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  syncExpenseSources();
  document.getElementById('modalContent').classList.add('ex-form');
  if (!id) {
    setExpenseEntryMode(mode);
    updateIncomeBankPreview();
  }
  syncExpenseCategoryInputs();
  if(mode==='category') await toggleExpenseCategoryPanel();
  bindModalSubmit(() => saveExpense(id || null));
  updateExpenseVoiceFormVisibility();
}

function setExpenseEntryMode(mode) {
  window._expenseEntryMode = mode === 'income' ? 'income' : 'expense';
  const expenseBtn = document.getElementById('expenseModeExpense');
  const incomeBtn = document.getElementById('expenseModeIncome');
  const expenseSection = document.getElementById('expenseFormExpenseSection');
  const incomeSection = document.getElementById('expenseFormIncomeSection');
  const isIncome = window._expenseEntryMode === 'income';
  const header=document.querySelector('.ex-form .modal-head h3');
  if(header){
    header.querySelector('b').textContent=document.getElementById('exSave').textContent=isIncome?'Add income':'Add expense';
    header.querySelector('small').textContent=isIncome?'Money coming in':'Track what you spent';
    header.querySelector('.ep-mark').textContent=isIncome?'+':'−';
  }
  if (expenseBtn) {
    expenseBtn.className = `expense-mode-tab${isIncome ? '' : ' active'}`;
    expenseBtn.setAttribute('aria-selected', isIncome ? 'false' : 'true');
  }
  if (incomeBtn) {
    incomeBtn.className = `expense-mode-tab${isIncome ? ' active' : ''}`;
    incomeBtn.setAttribute('aria-selected', isIncome ? 'true' : 'false');
  }
  if (expenseSection) expenseSection.style.display = isIncome ? 'none' : '';
  if (incomeSection) incomeSection.style.display = isIncome ? '' : 'none';
}

function updateIncomeBankPreview() {
  const bankId = document.getElementById('eIncomeBank')?.value || '';
  const amount = parseFloat(document.getElementById('eIncomeAmount')?.value || '0') || 0;
  const bank = (_bankAccounts || []).find((item) => String(item.id) === String(bankId));
  const bankCard = document.getElementById('eIncomeBankCard');
  const previewCard = document.getElementById('eIncomePreviewCard');
  const currentBalanceEl = document.getElementById('eIncomeCurrentBalance');
  const minBalanceEl = document.getElementById('eIncomeMinBalance');
  const nextBalanceEl = document.getElementById('eIncomeNextBalance');
  if (!bank) {
    if (bankCard) bankCard.style.display = 'none';
    if (previewCard) previewCard.style.display = 'none';
    return;
  }
  const currentBalance = Number(bank.balance || 0);
  const minBalance = Number(bank.min_balance || 0);
  if (bankCard) bankCard.style.display = 'block';
  if (currentBalanceEl) currentBalanceEl.textContent = fmtCur(currentBalance);
  if (minBalanceEl) minBalanceEl.textContent = `Minimum locked balance ${fmtCur(minBalance)}`;
  if (previewCard) previewCard.style.display = amount > 0 ? 'block' : 'none';
  if (nextBalanceEl) nextBalanceEl.textContent = fmtCur(currentBalance + amount);
}

async function createExpenseWithOptionalCard(body, cardMeta = {}) {
  const response = await api('/api/expenses', { method: 'POST', body });
  if (!response?.id) throw new Error(response?.error || 'Save failed');
  const createdId = response.id;
  const cardId = Number(cardMeta?.cardId || 0) || 0;
  if (cardId) {
    await api('/api/cc/txns', { method: 'POST', body: {
      card_id: cardId,
      txn_date: body.purchase_date,
      description: body.item_name,
      amount: Number(cardMeta?.amount) || Number(body.amount) || 0,
      discount_pct: Number(cardMeta?.cardDiscount) || 0,
      source: 'expense',
      source_id: createdId,
    }});
  }
  return createdId;
}

async function saveExpense(id) {
  if (!id && window._expenseEntryMode === 'income') {
    const incomeBankId = parseInt(document.getElementById('eIncomeBank')?.value || '', 10) || null;
    const incomeAmount = parseFloat(document.getElementById('eIncomeAmount')?.value || '0');
    if (!incomeBankId) { toast('Please select a bank account', 'warning'); return; }
    if (!Number.isFinite(incomeAmount) || incomeAmount <= 0) { toast('Enter a valid income amount', 'warning'); return; }
    const bank = (_bankAccounts || []).find((item) => Number(item.id) === Number(incomeBankId));
    if (!bank) { toast('Selected bank account was not found', 'error'); return; }
    const transactionDate = document.getElementById('eIncomeDate')?.value;
    if (!transactionDate) { toast('Select a transaction date', 'warning'); return; }
    const note=Array.from(new Set([document.getElementById('eIncomeSource').value.trim(),document.querySelector('.ep-income-types .chosen')?.value,document.getElementById('eIncomeNote').value.trim()].filter(Boolean))).join(' · ');
    const incomeRes = await api('/api/bank-accounts/adjust-balance', { method: 'POST', body: { bank_account_id: incomeBankId, amount: incomeAmount, note, transaction_date: transactionDate } });
    if (!incomeRes?.success) { toast(incomeRes?.error || 'Could not add income to bank balance', 'error'); return; }
    closeModal();
    toast(`${fmtCur(incomeAmount)} added to ${bank.bank_name}${bank.account_name ? ` - ${bank.account_name}` : ''}`, 'success');
    _expenseIncomeHistoryCacheUserId = null;
    _expenseIncomeHistoryCache = [];
    loadExpenses();
    return;
  }
  const original = id ? (_activeExpenseForm && String(_activeExpenseForm.id) === String(id) ? _activeExpenseForm : _findExpenseById(id)) : null;
  const bankVal = document.getElementById('eBank')?.value;
  const body = {
    item_name: document.getElementById('eName').value.trim() || original?.item_name || '',
    category: document.getElementById('eCategory')?.value.trim() || null,
    subcategory: document.getElementById('eSubcategory')?.value.trim() || null,
    amount: document.getElementById('eAmount').value || String(original?.amount ?? ''),
    purchase_date: document.getElementById('eDate').value || normalizeInputDate(original?.purchase_date) || '',
    is_extra: document.getElementById('eExtra').checked,
    bank_account_id: bankVal ? parseInt(bankVal, 10) : null,
  };
  const ccChecked = !!document.getElementById('ccLink')?.checked;
  const manualCardId = parseInt(document.getElementById('ccLinkCard')?.value || '', 10) || 0;
  const manualDiscPct = parseFloat(document.getElementById('ccLinkDisc')?.value || '0') || 0;
  if (!id && Array.isArray(_expenseVoiceBatch) && _expenseVoiceBatch.length) {
    const batchRows = _expenseVoiceBatch
      .map((entry) => {
        const entryAmount = Number(entry?.amount || 0);
        return {
          body: {
            item_name: String(entry?.item_name || entry?.merchant || '').trim(),
            category: String(entry?.category || '').trim() || null,
            subcategory: String(entry?.subcategory || '').trim() || null,
            amount: entryAmount,
            purchase_date: String(entry?.purchase_date || '').slice(0, 10) || todayStr(),
            is_extra: !!entry?.is_extra,
            bank_account_id: entry?.bank_account_id ? Number(entry.bank_account_id) : null,
          },
          card: {
            cardId: Number(entry?.card_id || 0),
            cardDiscount: Number(entry?.card_discount_pct || 0),
            amount: entryAmount,
          },
        };
      })
      .filter((row) => row.body.item_name && Number.isFinite(Number(row.body.amount)) && Number(row.body.amount) > 0 && row.body.purchase_date);
    if (!batchRows.length) { toast('Could not find valid voice expenses to save', 'error'); return; }
    for (const row of batchRows) {
      await createExpenseWithOptionalCard(row.body, row.card);
    }
    _activeExpenseForm = null;
    _editingExpCcTxnId = null;
    _editingExpCcLink = null;
    _expenseVoiceBatch = [];
    closeModal();
    loadExpenses();
    toast(`${batchRows.length} expenses added`, 'success');
    return;
  }
  if (body.category && body.category.length > 80) { toast('Category must be 80 characters or fewer', 'warning'); return; }
  if (body.subcategory && body.subcategory.length > 80) { toast('Subcategory must be 80 characters or fewer', 'warning'); return; }
  if (!body.item_name || !body.amount || !body.purchase_date) { toast('Please fill all fields', 'warning'); return; }
  const amountValue = parseFloat(body.amount);
  if (!Number.isFinite(amountValue) || amountValue <= 0) { toast('Amount must be greater than 0', 'warning'); return; }
  let r;
  if (id) {
    r = await api(`/api/expenses/${id}`, { method: 'PUT', body });
    if (!r?.success) { toast(r?.error || 'Update failed', 'error'); return; }
    const refreshed = await api(`/api/expenses/${id}`);
    if (refreshed?.expense) _activeExpenseForm = refreshed.expense;
    if (ccChecked) {
      const cardId = manualCardId;
      const discPct = manualDiscPct;
      if (_editingExpCcTxnId && _editingExpCcLink?.card_id == cardId) {
        await api(`/api/cc/txns/${_editingExpCcTxnId}`, { method: 'PUT', body: { discount_pct: discPct, txn_date: body.purchase_date, description: body.item_name, amount: amountValue } });
      } else {
        if (_editingExpCcTxnId) await api(`/api/cc/txns/${_editingExpCcTxnId}`, { method: 'DELETE' });
        await saveCcLinkIfChecked(body.item_name, amountValue, body.purchase_date, 'expense', id);
      }
    } else if (_editingExpCcTxnId) {
      await api(`/api/cc/txns/${_editingExpCcTxnId}`, { method: 'DELETE' });
    }
  }
  else {
    const createdId = await createExpenseWithOptionalCard(body, {
      cardId: ccChecked ? manualCardId : 0,
      cardDiscount: ccChecked ? manualDiscPct : 0,
      amount: amountValue,
    });
    r = { id: createdId };
  }
  const nextId = id || r?.id;
  if (nextId) {
    _expenseCache = _expenseCache.map((expense) => String(expense.id) === String(nextId)
      ? { ...expense, ...body, amount: amountValue, id: expense.id }
      : expense
    );
  }
  _activeExpenseForm = null;
  _editingExpCcTxnId = null;
  _editingExpCcLink = null;
  _expenseVoiceBatch = [];
  closeModal(); loadExpenses();
}

async function showExpenseScanModal() {
  if (!canAccessFeature('expense_scan')) {
    toast('Only admins can use Scan Image.', 'error');
    return;
  }
  if (!_expenseCategories.length) {
    try { await loadExpenseCategories(); } catch (_) {}
  }
  await refreshExpenseBanks();
  await getCcCardsForForm();
  _expenseScanDraft = null;
  _expenseScanCommonBankId = '';
  _expenseScanCommonDate = todayStr();
  _expenseScanCommonChargeMode = 'none';
  _expenseScanCommonCardId = '';
  _expenseScanCommonCardDiscount = 0;
  expensePopup('Scan Expense From Image','Upload a receipt to extract expenses','▣', `
    <div style="display:grid;gap:14px">
      <div style="font-size:13px;color:var(--t2)">Upload a receipt, bill, or expense screenshot. We will read the image, extract draft expense rows, and let you review them before anything is saved.</div>
      <label class="fl full">Receipt Image
        <input class="fi" id="expenseScanFile" type="file" accept="image/*">
      </label>
      <div class="fa">
        <button class="btn btn-p" onclick="scanExpenseImage()">Scan Image</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
      </div>
    </div>`);
}

function expenseScanBankOptionsHtml() {
  return expenseBankOptionsHtml(_expenseScanCommonBankId, '-- Do not deduct from bank --');
}

function expenseScanRowBankOptionsHtml(selectedValue) {
  return expenseBankOptionsHtml(selectedValue, '-- Use overall bank setting --');
}

function expenseScanCardOptionsHtml(selectedValue, includeOverallOption = false) {
  const prefix = includeOverallOption
    ? '<option value="">-- Use overall credit card setting --</option>'
    : '<option value="">-- Select credit card --</option>';
  return `${prefix}${(_ccCards || []).map((card) => `<option value="${card.id}" data-disc="${card.default_discount_pct || 0}" ${String(selectedValue || '') === String(card.id) ? 'selected' : ''}>${escHtml(card.card_name)} (${escHtml(card.bank_name)} **${escHtml(card.last4)})</option>`).join('')}`;
}

function expenseScanEffectiveDate(row) {
  return String(row?.purchase_date || _expenseScanCommonDate || _expenseScanDraft?.purchase_date || todayStr()).trim();
}

function expenseScanEffectiveBankId(row) {
  return row?.bank_account_id ? String(row.bank_account_id) : String(_expenseScanCommonBankId || '');
}

function expenseScanEffectiveChargeMode(row) {
  const rowMode = String(row?.charge_mode || '').trim();
  if (rowMode === 'card' || rowMode === 'none') return rowMode;
  return _expenseScanCommonChargeMode === 'card' ? 'card' : 'none';
}

function expenseScanEffectiveCardId(row) {
  return row?.card_id ? String(row.card_id) : String(_expenseScanCommonCardId || '');
}

function expenseScanEffectiveCardDiscount(row) {
  if (row?.card_discount_pct !== '' && row?.card_discount_pct != null && Number.isFinite(Number(row.card_discount_pct))) {
    return Number(row.card_discount_pct);
  }
  return Number(_expenseScanCommonCardDiscount || 0);
}

function renderExpenseScanReviewModal() {
  const draft = _expenseScanDraft || {};
  const rows = Array.isArray(draft.items) ? draft.items : [];
  const commonDate = _expenseScanCommonDate || draft.purchase_date || todayStr();
  const commonCardSelected = _expenseScanCommonChargeMode === 'card';
  expensePopup('Review Scanned Expenses','Check the details before saving','✓', `
    <div style="display:grid;gap:14px">
      <div style="display:grid;gap:8px;padding:14px;border:1px solid var(--border);border-radius:14px;background:var(--bg)">
        <div style="display:flex;flex-wrap:wrap;gap:8px 14px;font-size:13px;color:var(--t2)">
          <div><b style="color:var(--t1)">Merchant:</b> ${escHtml(draft.merchant || 'Scanned receipt')}</div>
          <div><b style="color:var(--t1)">Date:</b> ${escHtml(draft.purchase_date || 'Not found')}</div>
          <div><b style="color:var(--t1)">Total:</b> ${draft.total_amount ? fmtCur(draft.total_amount) : 'Not found'}</div>
        </div>
        <div style="display:inline-flex;align-items:center;gap:8px;width:max-content;padding:8px 12px;border-radius:999px;background:var(--green-light);color:var(--green);font-size:12px;font-weight:800">
          <span>AI parsed bill</span>
        </div>
        <div class="fg">
          <label class="fl">Overall Date
            <input class="fi" type="date" id="expenseScanCommonDate" value="${escHtml(commonDate)}" oninput="expenseScanSetCommonDate(this.value)">
          </label>
          <label class="fl">Deduct From Bank
            <select class="fi" id="expenseScanBank" onchange="expenseScanSetCommonBank(this.value)">${expenseScanBankOptionsHtml()}</select>
          </label>
        </div>
        ${_ccCards.length ? `
          <div style="display:grid;gap:10px;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--white)">
            <label class="fc" style="margin:0">
              <input type="checkbox" ${commonCardSelected ? 'checked' : ''} onchange="expenseScanSetCommonChargeMode(this.checked ? 'card' : 'none')">
              <span style="font-weight:600">Overall: Also charge rows to Credit Card</span>
            </label>
            <div class="fg" style="${commonCardSelected ? '' : 'display:none'}" id="expenseScanCommonCardFields">
              <label class="fl">Credit Card
                <select class="fi" id="expenseScanCommonCardId" onchange="expenseScanSetCommonCardId(this.value)">${expenseScanCardOptionsHtml(_expenseScanCommonCardId)}</select>
              </label>
              <label class="fl">Discount %
                <input class="fi" type="number" step="0.1" min="0" max="100" id="expenseScanCommonCardDiscount" value="${escHtml(String(_expenseScanCommonCardDiscount || 0))}" oninput="expenseScanSetCommonCardDiscount(this.value)">
              </label>
            </div>
          </div>`
          : `<div style="font-size:12px;color:var(--t3)">No credit cards found. Add one in Credit Cards if you want scanned rows charged to a card.</div>`}
      </div>
      <div style="font-size:12px;color:var(--t3)">Edit anything below. Only checked rows will be saved.</div>
      <datalist id="expenseCategoryList">${(_expenseCategories || []).map((cat) => `<option value="${escHtml(cat)}"></option>`).join('')}</datalist>
      <div style="display:grid;gap:10px;max-height:52vh;overflow:auto;padding-right:2px">
        ${rows.map((row, index) => `
          <div style="border:1px solid var(--border);border-radius:14px;padding:14px;background:var(--white)">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px">
              <label class="fc" style="margin:0"><input type="checkbox" ${row.selected !== false ? 'checked' : ''} onchange="expenseScanToggleRow(${index}, this.checked)"><span>Save this row</span></label>
              <div style="text-align:right">
                <div style="font-size:12px;color:var(--t3)">${fmtCur(row.amount || 0)}</div>
              </div>
            </div>
            <div class="fg">
              <label class="fl">Item Name<input class="fi" value="${escHtml(row.item_name || '')}" oninput="expenseScanSetField(${index}, 'item_name', this.value)"></label>
              <label class="fl">Amount After Discount<input class="fi" type="number" step="0.01" value="${escHtml(String(row.amount || ''))}" oninput="expenseScanSetField(${index}, 'amount', this.value)"></label>
              <label class="fl">Category<input class="fi" list="expenseCategoryList" value="${escHtml(row.category || '')}" maxlength="80" placeholder="Type category" oninput="expenseScanSetField(${index}, 'category', this.value)"></label>
              <label class="fl">Date<input class="fi" type="date" value="${escHtml(expenseScanEffectiveDate(row))}" oninput="expenseScanSetField(${index}, 'purchase_date', this.value)"></label>
              <label class="fl full">Deduct From Bank
                <select class="fi" onchange="expenseScanSetField(${index}, 'bank_account_id', this.value)">${expenseScanRowBankOptionsHtml(row.bank_account_id || '')}</select>
              </label>
              ${_ccCards.length ? `
                <label class="fl">Credit Card
                  <select class="fi" onchange="expenseScanSetField(${index}, 'charge_mode', this.value);renderExpenseScanReviewModal()">
                    <option value="" ${String(row.charge_mode || '') === '' ? 'selected' : ''}>Use overall setting</option>
                    <option value="none" ${String(row.charge_mode || '') === 'none' ? 'selected' : ''}>Do not charge</option>
                    <option value="card" ${String(row.charge_mode || '') === 'card' ? 'selected' : ''}>Charge to card</option>
                  </select>
                </label>
                ${expenseScanEffectiveChargeMode(row) === 'card' ? `
                  <label class="fl">Card
                    <select class="fi" onchange="expenseScanSetRowCard(${index}, this.value)">${expenseScanCardOptionsHtml(row.card_id || '', true)}</select>
                  </label>
                  <label class="fl">Card Discount %
                    <input class="fi" type="number" step="0.1" min="0" max="100" value="${escHtml(String(expenseScanEffectiveCardDiscount(row)))}" oninput="expenseScanSetField(${index}, 'card_discount_pct', this.value)">
                  </label>`
                  : ''}`
                : ''}
            </div>
            <div class="chip-group" style="margin-top:10px">
              <button class="chip ${row.is_extra ? '' : 'active'}" onclick="expenseScanSetType(${index}, false)">Fair / Regular</button>
              <button class="chip ${row.is_extra ? 'active' : ''}" onclick="expenseScanSetType(${index}, true)">Extra / Non-essential</button>
            </div>
          </div>`).join('')}
      </div>
      <div class="fa">
        <button class="btn btn-p" ${_expenseScanSaving ? 'disabled' : ''} onclick="saveScannedExpenses()">${_expenseScanSaving ? 'Saving...' : `Save Selected (${rows.filter((row) => row.selected !== false).length})`}</button>
        <button class="btn btn-g" ${_expenseScanSaving ? 'disabled' : ''} onclick="showExpenseScanModal()">Scan Another</button>
      </div>
    </div>`);
}

async function scanExpenseImage() {
  const file = document.getElementById('expenseScanFile')?.files?.[0];
  if (!file) { toast('Please choose an image first', 'warning'); return; }
  const fd = new FormData();
  fd.append('file', file);
  const scanBtn = document.querySelector('#modalContent .btn.btn-p');
  if (scanBtn) {
    scanBtn.disabled = true;
    scanBtn.textContent = 'Scanning...';
  }
  try {
    const res = await fetch('/api/expenses/scan-image', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || !data?.success || !Array.isArray(data?.draft?.items) || !data.draft.items.length) {
      throw new Error(data?.error || 'Could not extract any expense rows from this image');
    }
    _expenseScanDraft = {
      ...data.draft,
      items: data.draft.items.map((row) => ({
        item_name: String(row.item_name || '').trim(),
        amount: Number(row.amount || 0),
        purchase_date: row.purchase_date || '',
        category: row.category || '',
        is_extra: !!row.is_extra,
        bank_account_id: row.bank_account_id || '',
        charge_mode: row.card_id ? 'card' : '',
        card_id: row.card_id || '',
        card_discount_pct: row.card_discount_pct ?? '',
        selected: row.selected !== false,
      })),
    };
    _expenseScanCommonDate = data.draft.purchase_date || todayStr();
    _expenseScanCommonBankId = '';
    _expenseScanCommonChargeMode = 'none';
    _expenseScanCommonCardId = '';
    _expenseScanCommonCardDiscount = 0;
    renderExpenseScanReviewModal();
  } catch (error) {
    if (scanBtn) {
      scanBtn.disabled = false;
      scanBtn.textContent = 'Scan Image';
    }
    toast(error?.message || 'Could not scan image', 'error');
  }
}

function expenseScanSetCommonBank(value) {
  _expenseScanCommonBankId = value || '';
}

function expenseScanSetCommonDate(value) {
  _expenseScanCommonDate = value || todayStr();
  renderExpenseScanReviewModal();
}

function expenseScanSetCommonChargeMode(mode) {
  _expenseScanCommonChargeMode = mode === 'card' ? 'card' : 'none';
  renderExpenseScanReviewModal();
}

function expenseScanSetCommonCardId(value) {
  _expenseScanCommonCardId = value || '';
  if (value) {
    const selected = (_ccCards || []).find((card) => String(card.id) === String(value));
    if (selected) _expenseScanCommonCardDiscount = Number(selected.default_discount_pct || 0);
  }
  renderExpenseScanReviewModal();
}

function expenseScanSetCommonCardDiscount(value) {
  _expenseScanCommonCardDiscount = value === '' ? 0 : Number(value);
}

function expenseScanToggleRow(index, checked) {
  if (!_expenseScanDraft?.items?.[index]) return;
  _expenseScanDraft.items[index].selected = !!checked;
}

function expenseScanSetField(index, field, value) {
  if (!_expenseScanDraft?.items?.[index]) return;
  if (field === 'amount' || field === 'card_discount_pct') {
    _expenseScanDraft.items[index][field] = value === '' ? '' : Number(value);
    return;
  }
  _expenseScanDraft.items[index][field] = value;
}

function expenseScanSetRowCard(index, value) {
  if (!_expenseScanDraft?.items?.[index]) return;
  _expenseScanDraft.items[index].card_id = value || '';
  if (value) {
    const selected = (_ccCards || []).find((card) => String(card.id) === String(value));
    if (selected && (_expenseScanDraft.items[index].card_discount_pct === '' || _expenseScanDraft.items[index].card_discount_pct == null)) {
      _expenseScanDraft.items[index].card_discount_pct = Number(selected.default_discount_pct || 0);
    }
  }
  renderExpenseScanReviewModal();
}

function expenseScanSetType(index, isExtra) {
  if (!_expenseScanDraft?.items?.[index]) return;
  _expenseScanDraft.items[index].is_extra = !!isExtra;
  renderExpenseScanReviewModal();
}

async function saveScannedExpenses() {
  const draft = _expenseScanDraft;
  const rows = (draft?.items || []).filter((row) => row.selected !== false);
  if (!rows.length) { toast('Select at least one row to save', 'warning'); return; }
  for (const row of rows) {
    if (!String(row.item_name || '').trim()) { toast('Each selected row needs an item name', 'warning'); return; }
    const amount = Number(row.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) { toast('Each selected row needs a valid amount', 'warning'); return; }
    if (!String(expenseScanEffectiveDate(row) || '').trim()) { toast('Each selected row needs a date', 'warning'); return; }
    if (expenseScanEffectiveChargeMode(row) === 'card' && !expenseScanEffectiveCardId(row)) {
      toast('Each row charged to a credit card must have a card selected', 'warning');
      return;
    }
  }
  _expenseScanSaving = true;
  renderExpenseScanReviewModal();
  try {
    const savedMonths = new Set();
    for (const row of rows) {
      const effectiveDate = expenseScanEffectiveDate(row);
      const effectiveBankId = expenseScanEffectiveBankId(row);
      const effectiveChargeMode = expenseScanEffectiveChargeMode(row);
      const effectiveCardId = effectiveChargeMode === 'card' ? expenseScanEffectiveCardId(row) : '';
      const effectiveCardDiscount = effectiveChargeMode === 'card' ? expenseScanEffectiveCardDiscount(row) : 0;
      const body = {
        item_name: String(row.item_name || '').trim(),
        category: String(row.category || '').trim() || null,
        amount: Number(row.amount || 0),
        purchase_date: String(effectiveDate || '').trim(),
        is_extra: !!row.is_extra,
        bank_account_id: effectiveBankId ? Number(effectiveBankId) : null,
      };
      const result = await api('/api/expenses', { method: 'POST', body });
      if (!result?.id) throw new Error(result?.error || `Could not save "${body.item_name}"`);
      if (effectiveChargeMode === 'card' && effectiveCardId) {
        const ccTxnResult = await api('/api/cc/txns', { method: 'POST', body: {
          card_id: Number(effectiveCardId),
          txn_date: body.purchase_date,
          description: body.item_name,
          amount: body.amount,
          discount_pct: Number(effectiveCardDiscount || 0),
          source: 'expense',
          source_id: result.id,
        }});
        if (!ccTxnResult?.id && !ccTxnResult?.success) {
          throw new Error(ccTxnResult?.error || `Saved "${body.item_name}" but could not link it to the selected credit card`);
        }
      }
      const ym = String(body.purchase_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) savedMonths.add(ym);
    }
    _expenseScanSaving = false;
    _expenseScanDraft = null;
    _expenseScanCommonBankId = '';
    _expenseScanCommonDate = '';
    _expenseScanCommonChargeMode = 'none';
    _expenseScanCommonCardId = '';
    _expenseScanCommonCardDiscount = 0;
    closeModal();
    const currentMonthKey = `${expFilters.year}-${String(Number(expFilters.month) + 1).padStart(2, '0')}`;
    if (savedMonths.size === 1 && !savedMonths.has(currentMonthKey)) {
      const [year, month] = [...savedMonths][0].split('-').map(Number);
      const savedMonthLabel = new Date(year, Math.max(0, month - 1), 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
      expFilters.year = year;
      expFilters.month = month - 1;
      expFilters.page = 1;
      toast(`Saved ${rows.length} scanned expense${rows.length === 1 ? '' : 's'} and switched to ${savedMonthLabel}`, 'success', 4500);
    } else {
      toast(`Saved ${rows.length} scanned expense${rows.length === 1 ? '' : 's'}`, 'success');
    }
    loadExpenses();
  } catch (error) {
    _expenseScanSaving = false;
    renderExpenseScanReviewModal();
    toast(error?.message || 'Could not save scanned expenses', 'error');
  }
}

function deleteExpense(id) {
  const item=_findExpenseById(id);
  if(!item || item.is_income_history) return;
  expensePopup('Delete expense?', 'This action cannot be undone.', '×', `
    <div class="ep-review"><strong>${escHtml(item.item_name)}</strong><b>${fmtCur(item.amount)}</b></div>
    <div class="fa"><button class="btn btn-g" onclick="closeModal()">Cancel</button>
      <button class="btn btn-p" onclick="confirmExpenseDelete(${Number(id)},this)">Delete expense</button></div>`,'ep-danger');
}

async function confirmExpenseDelete(id,button) {
  button.disabled=true;
  try {
    const result=await api(`/api/expenses/${id}`,{method:'DELETE'});
    if(!result||result.error||result.success===false) throw new Error(result?.error||'Could not delete expense');
    if(button.isConnected) closeModal();
    if(currentTab==='expenses') await loadExpenses();
  } catch(error) {button.disabled=false;toast(error.message,'error');}
}

function showImportForm() {
  expensePopup('Import from CSV','Choose a transaction file','↑', `
    <div style="margin-bottom:16px">
      <input type="file" accept=".csv,.txt" id="csvFile" class="fi" onchange="previewCSV()">
      <p style="font-size:12px;color:var(--t3);margin-top:4px">Upload a .csv file with headers for Item, Amount, Date</p>
    </div>
    <div id="csvPreview"></div>`);
}

async function previewCSV() {
  const file = document.getElementById('csvFile').files[0];
  if (!file) return;
  const text = await file.text();
  const lines = text.split('\n').filter(l => l.trim());
  if (lines.length < 2) { document.getElementById('csvPreview').innerHTML = '<p style="color:var(--red)">No data rows found.</p>'; return; }
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));

  // Auto guess
  let guess = { name: '', amount: '', date: '', isExtra: '' };
  headers.forEach(h => {
    const l = h.toLowerCase();
    if (l.includes('item') || l.includes('name') || l.includes('desc')) guess.name = h;
    if (l.includes('amount') || l.includes('price') || l.includes('cost')) guess.amount = h;
    if (l.includes('date') || l.includes('time') || l.includes('purchased')) guess.date = h;
    if (l.includes('extra') || l.includes('type')) guess.isExtra = h;
  });

  const opts = (field) => headers.map(h => `<option value="${h}" ${guess[field]===h?'selected':''}>${h}</option>`).join('');

  document.getElementById('csvPreview').innerHTML = `
    <p style="font-size:13px;margin-bottom:8px">Found <b>${lines.length-1}</b> rows. Map columns:</p>
    <div class="fg">
      <label class="fl">Item Name *<select class="fi" id="mapName"><option value="">--</option>${opts('name')}</select></label>
      <label class="fl">Amount *<select class="fi" id="mapAmount"><option value="">--</option>${opts('amount')}</select></label>
      <label class="fl">Date *<select class="fi" id="mapDate"><option value="">--</option>${opts('date')}</select></label>
      <label class="fl">Is Extra<select class="fi" id="mapExtra"><option value="">--</option>${opts('isExtra')}</select></label>
    </div>
    <div class="fa"><button class="btn btn-p" onclick="doImport()">Import ${lines.length-1} rows</button><button class="btn btn-g" onclick="closeModal()">Cancel</button></div>`;
}

async function doImport() {
  const file = document.getElementById('csvFile').files[0];
  const mapping = JSON.stringify({
    name: document.getElementById('mapName').value,
    amount: document.getElementById('mapAmount').value,
    date: document.getElementById('mapDate').value,
    isExtra: document.getElementById('mapExtra').value,
  });
  const fd = new FormData();
  fd.append('file', file);
  fd.append('mapping', mapping);

  const res = await fetch('/api/expenses/import', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) { toast(`Imported ${data.imported} of ${data.total} rows`, 'success'); closeModal(); loadExpenses(); }
  else toast('Import failed: ' + (data.error || 'Unknown error'), 'error');
}

function showExcelImport() {
  expensePopup('Import from Excel','Choose a spreadsheet','↑', `
    <div style="background:var(--blue-l);border-radius:10px;padding:12px 16px;margin-bottom:16px;font-size:12px;color:var(--t2)">
      <b style="color:var(--t1)">Expected columns:</b>
      <span style="margin-left:10px"><b>B</b> Date &nbsp;&middot;&nbsp; <b>D</b> Description &nbsp;&middot;&nbsp; <b>E</b> Debit &nbsp;&middot;&nbsp; <b>F</b> Extras (Y/N)</span>
    </div>
    <div class="fg" style="margin-bottom:14px">
      <label class="fl full">File (.xlsx / .xls / .ods)
        <input type="file" accept=".xlsx,.xls,.ods" id="xlsxFile" class="fi">
      </label>
      <label class="fl">Password (if protected)
        <input type="password" id="xlsxPass" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      <label class="fl" style="justify-content:flex-end;padding-top:20px">
        <button class="btn btn-p" onclick="loadExcelSheets()">Load Sheets &rarr;</button>
      </label>
    </div>
    <div id="xlsxSheetArea"></div>
    <div id="xlsxPreview"></div>`);
}

async function loadExcelSheets() {
  const file = document.getElementById('xlsxFile').files[0];
  if (!file) { toast('Please select a file first', 'warning'); return; }
  const password = document.getElementById('xlsxPass').value;
  document.getElementById('xlsxSheetArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-bottom:10px">Reading file...</div>`;
  document.getElementById('xlsxPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  if (password) fd.append('password', password);
  let res, data;
  try {
    res = await fetch('/api/expenses/import-excel/sheets', { method: 'POST', body: fd });
    const rawText = await res.text();
    console.log('SHEETS RESPONSE [' + res.status + ']:', rawText.slice(0, 300));
    document.getElementById('xlsxSheetArea').innerHTML = `<div style="font-size:11px;color:var(--t3);margin-bottom:8px">Server [${res.status}]: ${rawText.slice(0,200)}</div>`;
    data = JSON.parse(rawText);
  } catch (e) {
    document.getElementById('xlsxSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">Network error: ${e.message}</p>`;
    return;
  }
  if (data.error) {
    document.getElementById('xlsxSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px;margin-bottom:10px">${data.error}</p>`;
    return;
  }
  const checkboxes = data.sheets.map((s, i) => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;cursor:pointer;background:var(--bg);margin-bottom:4px">
      <input type="checkbox" class="xlsx-sheet-cb" value="${s}" ${i===0?'checked':''} onchange="document.getElementById('xlsxPreview').innerHTML=''">
      <span style="font-size:13px">${s}</span>
    </label>`).join('');
  document.getElementById('xlsxSheetArea').innerHTML = `
    <div class="admin-filter-grid simple">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:12px;font-weight:600;color:var(--t2)">SELECT SHEETS</span>
        <span style="font-size:11px;color:var(--t3);cursor:pointer" onclick="document.querySelectorAll('.xlsx-sheet-cb').forEach(c=>c.checked=true)">Select all</span>
      </div>
      ${checkboxes}
    </div>
    <button class="btn btn-s" onclick="previewExcel()">Preview &rarr;</button>`;
  if (data.sheets.length === 1) previewExcel();
}

function getSelectedSheets() {
  return [...document.querySelectorAll('.xlsx-sheet-cb:checked')].map(c => c.value);
}

async function previewExcel() {
  const file = document.getElementById('xlsxFile').files[0];
  const sheets = getSelectedSheets();
  const password = document.getElementById('xlsxPass')?.value || '';
  if (!file) return;
  if (sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  document.getElementById('xlsxPreview').innerHTML = `<div style="color:var(--t3);font-size:13px">Loading preview...</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch('/api/expenses/import-excel/preview', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) { document.getElementById('xlsxPreview').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`; return; }
  if (data.count === 0) { document.getElementById('xlsxPreview').innerHTML = `<p style="color:var(--amber);font-size:13px">No valid rows found (${data.skipped} rows skipped - zero amount or missing data).</p>`; return; }
  const sheetLabel = sheets.length > 1 ? `${sheets.length} sheets` : `"${sheets[0]}"`;
  document.getElementById('xlsxPreview').innerHTML = `
    <p style="font-size:13px;margin-bottom:10px">Found <b>${data.count}</b> valid rows from ${sheetLabel} &nbsp;<span style="color:var(--t3)">(${data.skipped} skipped)</span></p>
    <div style="max-height:200px;overflow:auto;margin-bottom:14px">
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Description</th><th class="td-m">Amount</th><th>Type</th></tr></thead>
        <tbody>${data.preview.map(r => `<tr>
          <td>${fmtDate(r.purchase_date)}</td><td>${r.item_name}</td>
          <td class="td-m">${fmtCur(r.amount)}</td>
          <td><span class="badge ${r.is_extra?'b-extra':'b-fair'}">${r.is_extra?'Extra':'Regular'}</span></td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="doExcelImport()">Import all ${data.count} rows</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`;
}


async function doExcelImport() {
  const file = document.getElementById('xlsxFile').files[0];
  const sheets = getSelectedSheets();
  const password = document.getElementById('xlsxPass')?.value || '';
  if (!file || sheets.length === 0) return;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch('/api/expenses/import-excel', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) { toast(`Imported ${data.imported} expenses successfully`, 'success'); closeModal(); loadExpenses(); }
  else toast('Import failed: ' + (data.error || 'Unknown error'), 'error');
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// FRIENDS & LOANS
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function loadFriends() {
  const data = await api('/api/friends');
  if (!data) return;
  let list = data.friends || [];
  const nb = data.netBalance;

  if (friendSort === 'name') list.sort((a,b) => a.name.localeCompare(b.name));
  else if (friendSort === 'high') list.sort((a,b) => b.balance - a.balance);
  else list.sort((a,b) => a.balance - b.balance);

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div class="summary-card" style="text-align:center">
        <div class="summary-label">NET BALANCE</div>
        <div class="summary-amount" style="color:${balColorLight(nb)}">${fmtCur(nb)}</div>
        <div class="summary-words">${nb<0?'Overall you owe':'Overall you are owed'}</div>
      </div>
      <div class="filter-row">
        <button class="btn btn-p btn-sm" onclick="showAddFriend()">+ Add Friend</button>
        <button class="btn btn-s btn-sm" onclick="showFriendExcelImport()">Import Excel</button>
        <button class="btn btn-s btn-sm" onclick="showFriendsShareModal()" title="Share your friends list">Share</button>
        <button class="btn btn-s btn-sm" onclick="downloadFriendsPdf()">PDF</button>
        <div class="chip-group">
          ${['name','high','low'].map(s=>`<button class="chip ${friendSort===s?'active':''}" onclick="friendSort='${s}';loadFriends()">${s==='name'?'A-Z':s==='high'?'Highest':'Lowest'}</button>`).join('')}
        </div>
      </div>
      <div>${list.length===0?'<div class="empty-td">No friends yet. Add one to start tracking loans.</div>':''}
        ${list.map(f => {
          const safeName = String(f.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          const safeDeleteName = safeName || 'this friend';
          const linkedLabel = f.linked_user_display_name
            ? `${f.linked_user_display_name}${f.linked_user_username ? ` (@${f.linked_user_username})` : ''}`
            : 'Not linked';
          const safeLinkedLabel = String(linkedLabel).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          return `<div class="friend-card">
          <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer" onclick="selectedFriend=${f.id};loadFriendDetail()">
            <div class="avatar">${escHtml((f.name || '?')[0].toUpperCase())}</div>
            <div class="friend-info">
              <div class="friend-name">${escHtml(f.name)}</div>
              <div style="font-size:11px;color:${balColor(f.balance)}">${f.balance<0?'You owe':f.balance>0?'They owe':'Settled'}</div>
              <div style="font-size:11px;color:${f.linked_user_id ? 'var(--green)' : 'var(--t3)'};margin-top:2px">${f.linked_user_id ? `Linked to ${escHtml(linkedLabel)}` : 'Link to an app user to share split history'}</div>
            </div>
            <div class="friend-bal" style="color:${balColor(f.balance)}">${fmtCur(f.balance)}</div>
          </div>
          <button class="btn-d" style="color:var(--blue)" onclick="stopEvent(event);showFriendLinkModal(${f.id}, '${safeName}', ${f.linked_user_id || 'null'}, '${safeLinkedLabel}')">${f.linked_user_id ? 'Manage' : 'Link'}</button>
          <button class="btn-d" style="color:var(--em)" onclick="stopEvent(event);showEditFriend(${f.id}, '${safeName}')">Edit</button>
          <button class="btn-d" style="color:var(--red)" onclick="stopEvent(event);deleteFriend(${f.id}, '${safeDeleteName}')">Del</button>
        </div>`;
        }).join('')}
      </div>
    </div>`;
}

function _groupReceivedDivideSessions(groups) {
  const sessions = {};
  (groups || []).forEach((group) => {
    const sessionKey = group.session_id || `_solo_${group.id}`;
    const key = `${group.owner_user_id}:${sessionKey}`;
    if (!sessions[key]) {
      sessions[key] = {
        key,
        session_key: sessionKey,
        owner_user_id: Number(group.owner_user_id),
        owner_name: group.owner_name,
        heading: group.heading || group.details,
        divide_date: group.divide_date,
        total_share_amount: 0,
        items: [],
      };
    }
    sessions[key].items.push(group);
    sessions[key].total_share_amount += Number(group.friend_share_amount || 0);
  });
  return Object.values(sessions).sort((a, b) => String(b.divide_date || '').localeCompare(String(a.divide_date || '')));
}

function _sharedDividePersonRows(group) {
  const splits = group.splits || [];
  const friendsTotal = splits.reduce((sum, split) => sum + Number(split.share_amount || 0), 0);
  const ownerShare = Math.round((Number(group.total_amount || 0) - friendsTotal) * 100) / 100;
  const rows = [];
  if (ownerShare > 0.005) {
    rows.push({
      name: `${group.owner_name || 'Owner'} (owner)`,
      share: ownerShare,
      paid: group.paid_by === 'You' ? Number(group.total_amount || 0) : 0,
      isTarget: false,
    });
  }
  splits.forEach((split) => {
    rows.push({
      name: split.friend_name,
      share: Number(split.share_amount || 0),
      paid: group.paid_by === split.friend_name ? Number(group.total_amount || 0) : 0,
      isTarget: Number(split.friend_id) === Number(group.friend_id),
    });
  });
  return rows;
}

function _sharedDivideSessionSummary(session) {
  const totals = new Map();
  (session?.items || []).forEach((group) => {
    _sharedDividePersonRows(group).forEach((person) => {
      const key = String(person.name || '');
      const current = totals.get(key) || { name: person.name, share: 0, paid: 0, isTarget: false };
      current.share += Number(person.share || 0);
      current.paid += Number(person.paid || 0);
      current.isTarget = current.isTarget || !!person.isTarget;
      totals.set(key, current);
    });
  });
  return [...totals.values()];
}

function renderReceivedDivideShares(groups) {
  const sessions = _groupReceivedDivideSessions(groups);
  if (!sessions.length) return '';
  return `
    <div style="margin-top:26px">
      <div style="font-size:16px;font-weight:700;margin-bottom:10px">Shared Split History</div>
      <div style="font-size:12px;color:var(--t3);margin-bottom:12px">Friends can share saved split sessions with you after linking your account. This view is read-only, and you can hide any shared session whenever you want.</div>
      <div style="display:grid;gap:12px">
        ${sessions.map((session) => `
          <div class="card" style="padding:16px">
            <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
              <div>
                <div style="font-size:15px;font-weight:700">${escHtml(session.heading || 'Shared split')}</div>
                <div style="font-size:12px;color:var(--t3);margin-top:4px">Shared by ${escHtml(session.owner_name || 'Unknown')} · ${fmtDate(session.divide_date)} · ${session.items.length} item${session.items.length !== 1 ? 's' : ''}</div>
                <div style="font-size:12px;color:${session.total_share_amount > 0 ? 'var(--red)' : 'var(--t3)'};margin-top:6px;font-weight:600">${session.total_share_amount > 0 ? `You owe ${fmtCur(session.total_share_amount)}` : 'No amount owed'}</div>
              </div>
              <button class="btn-d" style="color:var(--red)" onclick="hideSharedDivideSession(${session.owner_user_id}, '${String(session.session_key).replace(/'/g, "\\'")}')">Hide</button>
            </div>
            <div style="margin-top:14px;display:grid;gap:10px">
              ${session.items.map((group) => `
                <div style="border:1px solid var(--br);border-radius:12px;padding:12px;background:var(--bg2)">
                  <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
                    <div>
                      <div style="font-size:13px;font-weight:700">${escHtml(group.details || session.heading || 'Split item')}</div>
                      <div style="font-size:11px;color:var(--t3);margin-top:3px">Paid by ${escHtml(group.paid_by || 'Unknown')} · Total ${fmtCur(group.total_amount || 0)}</div>
                    </div>
                    <div style="font-size:13px;font-weight:700;color:var(--red)">Your share ${fmtCur(group.friend_share_amount || 0)}</div>
                  </div>
                  <div style="margin-top:10px;border-top:1px solid var(--br);padding-top:10px">
                    ${_sharedDividePersonRows(group).map((person) => {
                      const net = Math.round((Number(person.share || 0) - Number(person.paid || 0)) * 100) / 100;
                      const netLabel = Math.abs(net) < 0.005
                        ? 'Settled'
                        : net > 0
                          ? `Owes ${fmtCur(net)}`
                          : `Gets back ${fmtCur(Math.abs(net))}`;
                      const netColor = Math.abs(net) < 0.005 ? 'var(--t3)' : net > 0 ? 'var(--red)' : 'var(--green)';
                      return `
                        <div style="display:flex;justify-content:space-between;gap:12px;padding:6px 0;${person.isTarget ? 'font-weight:700' : ''}">
                          <div>
                            <div style="font-size:13px;color:var(--t1)">${escHtml(person.name)}${person.isTarget ? ' (you)' : ''}</div>
                            <div style="font-size:11px;color:var(--t3)">Share ${fmtCur(person.share || 0)} · Paid ${person.paid ? fmtCur(person.paid) : '-'}</div>
                          </div>
                          <div style="font-size:12px;color:${netColor};font-weight:700;align-self:center">${netLabel}</div>
                        </div>`;
                    }).join('')}
                  </div>
                </div>`).join('')}
            </div>
            <div style="margin-top:14px;border-top:1px solid var(--br);padding-top:12px">
              <div style="font-size:12px;font-weight:700;color:var(--t2);margin-bottom:8px;letter-spacing:.3px">SESSION TOTAL</div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th class="td-m">Share</th>
                      <th class="td-m">Paid</th>
                      <th class="td-m">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${_sharedDivideSessionSummary(session).map((person) => {
                      const net = Math.round((Number(person.share || 0) - Number(person.paid || 0)) * 100) / 100;
                      const diffLabel = Math.abs(net) < 0.005
                        ? 'Settled'
                        : net > 0
                          ? `Owes ${fmtCur(net)}`
                          : `Owed ${fmtCur(Math.abs(net))}`;
                      const diffColor = Math.abs(net) < 0.005 ? 'var(--t3)' : net > 0 ? 'var(--red)' : 'var(--green)';
                      return `<tr${person.isTarget ? ' style="font-weight:700"' : ''}>
                        <td>${escHtml(person.name)}${person.isTarget ? ' (you)' : ''}</td>
                        <td class="td-m">${fmtCur(person.share || 0)}</td>
                        <td class="td-m">${person.paid ? fmtCur(person.paid) : '-'}</td>
                        <td class="td-m" style="color:${diffColor}">${diffLabel}</td>
                      </tr>`;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
}

let _friendLinkSearchTimeout = null;
function showFriendLinkModal(friendId, friendName, linkedUserId, linkedLabel) {
  openModal(`Link Friend: ${friendName}`, `
    <div style="font-size:13px;color:var(--t2);margin-bottom:14px">Link this friend to an app account so saved split history can be shared with them. They will only get a view-only copy and can hide it from their side anytime.</div>
    <div style="background:${linkedUserId ? 'var(--green-l)' : 'var(--bg2)'};border-radius:10px;padding:10px 12px;font-size:13px;color:${linkedUserId ? 'var(--green)' : 'var(--t2)'};margin-bottom:14px">
      ${linkedUserId ? `Currently linked to <b>${escHtml(linkedLabel || 'app user')}</b>.` : 'This friend is not linked yet.'}
      ${linkedUserId ? ` <button class="btn-d" style="color:var(--red);margin-left:8px" onclick="unlinkFriendFromUser(${friendId})">Unlink</button>` : ''}
    </div>
    <label class="fl">Search app users
      <input class="fi" id="friendLinkSearchQ" placeholder="Type username or display name..." oninput="searchFriendLinkUsers()">
    </label>
    <div id="friendLinkSearchResults" style="margin-top:10px"></div>
    <div class="fa" style="margin-top:18px">
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>
    <input type="hidden" id="friendLinkId" value="${friendId}">`);
}

function searchFriendLinkUsers() {
  clearTimeout(_friendLinkSearchTimeout);
  _friendLinkSearchTimeout = setTimeout(async () => {
    const q = document.getElementById('friendLinkSearchQ')?.value?.trim();
    const box = document.getElementById('friendLinkSearchResults');
    if (!box) return;
    if (!q || q.length < 2) {
      box.innerHTML = '<div style="font-size:12px;color:var(--t3)">Type at least 2 characters to search.</div>';
      return;
    }
    const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
    const users = data?.users || [];
    box.innerHTML = users.length
      ? users.map((u) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border:1px solid var(--br);border-radius:10px;margin-bottom:6px;font-size:13px">
          <div>${escHtml(u.display_name || u.username)} <span style="color:var(--t3);font-size:11px">@${escHtml(u.username || '')}</span></div>
          <button class="btn btn-p btn-sm" onclick="linkFriendToUserAccount(${u.id})">Link</button>
        </div>`).join('')
      : '<div style="font-size:12px;color:var(--t3)">No matching users found.</div>';
  }, 250);
}

async function linkFriendToUserAccount(linkedUserId) {
  const friendId = parseInt(document.getElementById('friendLinkId')?.value || '0', 10);
  if (!friendId || !linkedUserId) return;
  const res = await api(`/api/friends/${friendId}/link-user`, { method: 'PUT', body: { linked_user_id: linkedUserId } });
  if (res?.success) {
    closeModal();
    toast('Friend linked to app user', 'success');
    if (selectedFriend) await loadFriendDetail(true);
    else await loadFriends();
  } else {
    toast(res?.error || 'Failed to link friend', 'error');
  }
}

async function unlinkFriendFromUser(friendId) {
  const res = await api(`/api/friends/${friendId}/link-user`, { method: 'PUT', body: { linked_user_id: null } });
  if (res?.success) {
    closeModal();
    toast('Friend unlinked', 'success');
    if (selectedFriend) await loadFriendDetail(true);
    else await loadFriends();
  } else {
    toast(res?.error || 'Failed to unlink friend', 'error');
  }
}

async function hideSharedDivideSession(ownerUserId, sessionKey) {
  if (!await confirmDialog('Hide this shared split session from your view?')) return;
  const res = await api('/api/divide/shared/hide', { method: 'POST', body: { owner_user_id: ownerUserId, session_key: sessionKey } });
  if (res?.success) {
    toast('Hidden from your shared history', 'success');
    if (currentTab === 'divide') {
      const sharedData = await api('/api/divide/shared');
      _divSharedGroups = sharedData?.groups || [];
      _divSharedExpandedId = null;
      const body = document.getElementById('divSharedHistoryBody');
      if (body) body.innerHTML = _buildSharedGroupRows().join('');
      const lbl = document.querySelector('#divSharedHistorySection .div-shared-count');
      if (lbl) {
        const sessions = _buildSharedSessions();
        lbl.textContent = `${sessions.length} session${sessions.length !== 1 ? 's' : ''}, ${_divSharedGroups.length} item${_divSharedGroups.length !== 1 ? 's' : ''}`;
      }
      if (!_divSharedGroups.length) renderDivide();
    } else {
      await loadFriends();
    }
  } else {
    toast(res?.error || 'Failed to hide session', 'error');
  }
}

function showAddFriendLegacy() {
  openModal('Add Friend', `
    <label class="fl">Friend's Name<input class="fi" id="fName" placeholder="Enter name" autofocus></label>
    <div class="fa" style="margin-top:16px"><button class="btn btn-p" onclick="addFriend()">Add</button><button class="btn btn-g" onclick="closeModal()">Cancel</button></div>`);
}

async function addFriend() {
  const name = document.getElementById('fName').value.trim().replace(/\s+/g, ' ');
  const validationError = validateFriendNameInput(name);
  if (validationError) { toast(validationError, 'warning'); return; }
  await api('/api/friends', { method: 'POST', body: { name } });
  closeModal(); loadFriends();
}

async function deleteFriend(id, name) {
  if (!await confirmDialog(`Delete ${name} and all their transactions?`)) return;
  await api(`/api/friends/${id}`, { method: 'DELETE' });
  loadFriends();
}

function showEditFriendLegacy(id, currentName) {
  openModal('Edit Friend', `
    <label class="fl">Friend's Name
      <input class="fi" id="fEditName" value="${currentName}" autofocus>
    </label>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="renameFriend(${id})">Save</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

async function renameFriend(id) {
  const name = document.getElementById('fEditName').value.trim();
  const validationError = validateFriendNameInput(name);
  if (validationError) { toast(validationError, 'warning'); return; }
  await api(`/api/friends/${id}`, { method: 'PUT', body: { name } });
  closeModal(); loadFriends();
}

function showFriendExcelImport() {
  openModal('Import Friends from Excel', `
    <div style="background:var(--blue-l);border-radius:10px;padding:12px 16px;margin-bottom:16px;font-size:12px;color:var(--t2)">
      <b style="color:var(--t1)">Sheet name = Friend name.</b>
      &nbsp;Each sheet is imported as one friend's transactions.
    </div>
    <div class="fg" style="margin-bottom:14px">
      <label class="fl full">File (.xlsx / .xls)
        <input type="file" accept=".xlsx,.xls" id="fiFile" class="fi">
      </label>
      <label class="fl">Password (if protected)
        <input type="password" id="fiPass" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      <label class="fl" style="justify-content:flex-end;padding-top:20px">
        <button class="btn btn-p" onclick="loadFriendImportSheets()">Load Sheets &rarr;</button>
      </label>
    </div>
    <div id="fiSheetArea"></div>
    <div id="fiMapping" style="display:none">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:8px">MAP COLUMNS</div>
      <div class="fg">
        <label class="fl">Details / About *<select id="fiMapDetails" class="fi"></select></label>
        <label class="fl">Date *<select id="fiMapDate" class="fi"></select></label>
        <label class="fl">Paid (you gave) *<select id="fiMapPaid" class="fi"></select></label>
        <label class="fl">Received (you got) *<select id="fiMapReceived" class="fi"></select></label>
      </div>
      <button class="btn btn-s btn-sm" style="margin-top:4px" onclick="previewFriendImport()">Preview &rarr;</button>
    </div>
    <div id="fiPreview"></div>`);
}

let _fiSheetHeaders = [];

async function loadFriendImportSheets() {
  const file = document.getElementById('fiFile').files[0];
  if (!file) { toast('Please select a file first', 'warning'); return; }
  const password = document.getElementById('fiPass').value;
  document.getElementById('fiSheetArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-bottom:10px">Reading file...</div>`;
  document.getElementById('fiMapping').style.display = 'none';
  document.getElementById('fiPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  if (password) fd.append('password', password);
  let data;
  try {
    const res = await fetch('/api/friends/import-excel/sheets', { method: 'POST', body: fd });
    data = await res.json();
  } catch (e) {
    document.getElementById('fiSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">Network error: ${e.message}</p>`;
    return;
  }
  if (data.error) {
    document.getElementById('fiSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`;
    return;
  }

  // Use headers from first sheet that has headers, for column mapping
  const firstWithHeaders = data.sheets.find(s => s.headers && s.headers.length > 0);
  _fiSheetHeaders = firstWithHeaders?.headers || [];

  const checkboxes = data.sheets.map((s, i) => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;cursor:pointer;background:var(--bg);margin-bottom:4px">
      <input type="checkbox" class="fi-sheet-cb" value="${s.name}" ${i < 10 ? 'checked' : ''}>
      <span style="font-size:13px">${s.name}</span>
    </label>`).join('');

  document.getElementById('fiSheetArea').innerHTML = `
    <div style="margin-bottom:14px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:12px;font-weight:600;color:var(--t2)">SELECT SHEETS (friends)</span>
        <span style="font-size:11px;color:var(--t3);cursor:pointer" onclick="document.querySelectorAll('.fi-sheet-cb').forEach(c=>c.checked=true)">Select all</span>
      </div>
      <div style="max-height:160px;overflow-y:auto">${checkboxes}</div>
    </div>`;

  // Populate column mapping dropdowns
  if (_fiSheetHeaders.length === 0) {
    document.getElementById('fiMapping').innerHTML = `<p style="color:var(--amber);font-size:13px">Could not read column headers from row 1. Make sure your Excel sheet has headers in the first row.</p>`;
    document.getElementById('fiMapping').style.display = 'block';
    return;
  }
  const opts = _fiSheetHeaders.map(h => `<option value="${h.col}">${h.name} (Col ${String.fromCharCode(64 + h.col)})</option>`).join('');
  ['fiMapDetails','fiMapDate','fiMapPaid','fiMapReceived'].forEach(id => {
    document.getElementById(id).innerHTML = opts;
  });

  // Auto-detect columns by header name
  const autoMap = { fiMapDetails: ['about','details','description','narration'],
                    fiMapDate:    ['date','dt'],
                    fiMapPaid:    ['paid','debit','gave','lent'],
                    fiMapReceived:['received','credit','got','returned'] };
  Object.entries(autoMap).forEach(([id, keywords]) => {
    const match = _fiSheetHeaders.find(h => keywords.some(k => h.name.toLowerCase().includes(k)));
    if (match) document.getElementById(id).value = match.col;
  });

  document.getElementById('fiMapping').style.display = 'block';
}

async function previewFriendImport() {
  const file = document.getElementById('fiFile').files[0];
  const password = document.getElementById('fiPass')?.value || '';
  const sheets = [...document.querySelectorAll('.fi-sheet-cb:checked')].map(c => c.value);
  if (!file || sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  const mapping = {
    details:  parseInt(document.getElementById('fiMapDetails').value),
    date:     parseInt(document.getElementById('fiMapDate').value),
    paid:     parseInt(document.getElementById('fiMapPaid').value),
    received: parseInt(document.getElementById('fiMapReceived').value),
  };
  document.getElementById('fiPreview').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-top:12px">Loading preview...</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheet', sheets[0]);
  fd.append('mapping', JSON.stringify(mapping));
  if (password) fd.append('password', password);
  const res = await fetch('/api/friends/import-excel/preview', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) { document.getElementById('fiPreview').innerHTML = `<p style="color:var(--red);font-size:13px;margin-top:10px">${data.error}</p>`; return; }
  if (data.count === 0) { document.getElementById('fiPreview').innerHTML = `<p style="color:var(--amber);font-size:13px;margin-top:10px">No valid rows found in "${sheets[0]}" (${data.skipped} skipped).</p>`; return; }
  const sheetLabel = sheets.length > 1 ? `${sheets.length} sheets` : `"${sheets[0]}"`;
  document.getElementById('fiPreview').innerHTML = `
    <div style="margin-top:14px">
      <p style="font-size:13px;margin-bottom:8px">Preview of <b>"${sheets[0]}"</b> - <b>${data.count}</b> rows
        <span style="color:var(--t3)">(${data.skipped} skipped)</span>
        ${sheets.length > 1 ? `&nbsp;+&nbsp;<span style="color:var(--em);font-weight:600">${sheets.length - 1} more sheet${sheets.length>2?'s':''}</span>` : ''}
      </p>
      <div style="max-height:180px;overflow:auto;margin-bottom:14px">
        <div class="table-wrap"><table>
          <thead><tr><th>Date</th><th>Details</th><th class="td-m">Paid</th><th class="td-m">Received</th></tr></thead>
          <tbody>${data.preview.map(r => `<tr>
            <td>${fmtDate(r.txn_date)}</td><td>${r.details}</td>
            <td class="td-m" style="color:${r.paid>0?'var(--red)':'var(--t3)'}">${r.paid>0?fmtCur(r.paid):'-'}</td>
            <td class="td-m" style="color:${r.received>0?'var(--green)':'var(--t3)'}">${r.received>0?fmtCur(r.received):'-'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="fa">
        <button class="btn btn-p" onclick="doFriendExcelImport()">Import ${sheetLabel}</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
      </div>
    </div>`;
}

async function doFriendExcelImport() {
  const file = document.getElementById('fiFile').files[0];
  const password = document.getElementById('fiPass')?.value || '';
  const sheets = [...document.querySelectorAll('.fi-sheet-cb:checked')].map(c => c.value);
  if (!file || sheets.length === 0) return;
  const mapping = {
    details:  parseInt(document.getElementById('fiMapDetails').value),
    date:     parseInt(document.getElementById('fiMapDate').value),
    paid:     parseInt(document.getElementById('fiMapPaid').value),
    received: parseInt(document.getElementById('fiMapReceived').value),
  };
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  fd.append('mapping', JSON.stringify(mapping));
  if (password) fd.append('password', password);
  const res = await fetch('/api/friends/import-excel', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) {
    const summary = data.results.map(r => `${r.sheet}: ${r.imported} rows`).join(' | ');
    toast(`Imported ${data.totalImported} transactions across ${data.results.length} friend(s) - ${summary}`, 'success', 5000);
    closeModal();
    loadFriends();
  } else {
    toast('Import failed: ' + (data.error || 'Unknown error'), 'error');
  }
}

// Loan detail state
let _loanAllTxns = [];
let _loanFriend = null;
let _loanBalance = {};
let loanFilters = { year: '', month: '', date: '', search: '', type: '' };
let loanSort = { col: 'date', dir: 'desc' };
let loanPage = 1;
const loanPageSize = 50;

async function loadFriendDetail(keepFilters) {
  if (!keepFilters) {
    loanFilters = { year: '', month: '', date: '', search: '', type: '' };
    loanSort = { col: 'date', dir: 'desc' };
    loanPage = 1;
  }
  const fData = await api('/api/friends');
  const f = (fData?.friends||[]).find(x => x.id == selectedFriend);
  if (!f) { selectedFriend = null; loadFriends(); return; }
  _loanFriend = f;

  const data = await api(`/api/loans/${f.id}`);
  _loanAllTxns = (data?.transactions || []).map((txn) => ({
    ...txn,
    txn_date: normalizeTxnDateValue(txn?.txn_date),
  }));
  _loanBalance = { balance: data?.balance || 0, totalPaid: data?.totalPaid || 0, totalReceived: data?.totalReceived || 0 };

  renderFriendDetail();
}

function renderFriendDetail() {
  const f = _loanFriend;
  const { balance, totalPaid, totalReceived } = _loanBalance;

  // Build year options from data
  const years = [...new Set(_loanAllTxns.map(t => t.txn_date?.substring(0,4)).filter(Boolean))].sort((a,b) => b-a);
  const yearOpts = `<option value="">All Years</option>${years.map(y=>`<option value="${y}" ${loanFilters.year===y?'selected':''}>${y}</option>`).join('')}`;
  const monthOpts = `<option value="">All Months</option>${['01','02','03','04','05','06','07','08','09','10','11','12'].map((m,i)=>`<option value="${m}" ${loanFilters.month===m?'selected':''}>${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][i]}</option>`).join('')}`;

  // Filter
  let txns = _loanAllTxns.filter(t => {
    if (loanFilters.year   && !t.txn_date?.startsWith(loanFilters.year)) return false;
    if (loanFilters.month  && t.txn_date?.substring(5,7) !== loanFilters.month) return false;
    if (loanFilters.date   && t.txn_date !== loanFilters.date) return false;
    if (loanFilters.search && !t.details?.toLowerCase().includes(loanFilters.search.toLowerCase())) return false;
    if (loanFilters.type === 'paid'     && !(t.paid > 0))     return false;
    if (loanFilters.type === 'received' && !(t.received > 0)) return false;
    return true;
  });

  // Sort
  txns = [...txns].sort((a, b) => {
    let va, vb;
    if (loanSort.col === 'date')     { va = a.txn_date; vb = b.txn_date; }
    else if (loanSort.col === 'details') { va = a.details?.toLowerCase(); vb = b.details?.toLowerCase(); }
    else if (loanSort.col === 'paid')     { va = a.paid;     vb = b.paid; }
    else if (loanSort.col === 'received') { va = a.received; vb = b.received; }
    if (va < vb) return loanSort.dir === 'asc' ? -1 : 1;
    if (va > vb) return loanSort.dir === 'asc' ? 1 : -1;
    return 0;
  });

  // Filtered totals
  const fPaid = txns.reduce((s,t) => s + (t.paid||0), 0);
  const fReceived = txns.reduce((s,t) => s + (t.received||0), 0);
  const isFiltered = loanFilters.year || loanFilters.month || loanFilters.date || loanFilters.search || loanFilters.type;

  // Paginate
  const totalPages = Math.ceil(txns.length / loanPageSize) || 1;
  if (loanPage > totalPages) loanPage = totalPages;
  const pageStart = (loanPage - 1) * loanPageSize;
  const pageTxns = txns.slice(pageStart, pageStart + loanPageSize);

  function th(col, label, align) {
    const active = loanSort.col === col;
    const arrow = active ? (loanSort.dir === 'asc' ? ' &uarr;' : ' &darr;') : '';
    const style = align ? `style="text-align:${align};cursor:pointer"` : 'style="cursor:pointer"';
    return `<th ${style} onclick="loanToggleSort('${col}')">${label}${arrow}</th>`;
  }

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <button class="back-btn" onclick="selectedFriend=null;loadFriends()">&larr; Back to Friends</button>
      <div class="summary-card" style="text-align:center">
        <div style="font-size:22px;font-weight:700">${f.name}</div>
        <div class="summary-amount" style="color:${balColorLight(balance)}">${balance < 0 ? '- ' : balance > 0 ? '+ ' : ''}${fmtCur(Math.abs(balance))}</div>
        <div class="summary-words">${balance<0?'You owe them':balance>0?'They owe you':'All settled'}</div>
        <div style="border-top:1px solid rgba(255,255,255,0.15);margin-top:16px;padding-top:16px">
          <div class="bal-split">
            <div><div style="font-size:11px;color:rgba(255,255,255,0.5)">You Paid</div><div style="font-family:var(--mono);font-weight:600;margin-top:4px">${fmtCur(totalPaid)}</div></div>
            <div><div style="font-size:11px;color:rgba(255,255,255,0.5)">You Received</div><div style="font-family:var(--mono);font-weight:600;margin-top:4px">${fmtCur(totalReceived)}</div></div>
          </div>
        </div>
      </div>

      <div class="filter-row" style="margin-bottom:16px">
        <button class="btn btn-p btn-sm" onclick="showLoanForm(${f.id})">+ Add Transaction</button>
        <button class="btn btn-s btn-sm" onclick="downloadFriendDetailPdf()">PDF</button>
        <select class="fi" style="width:110px;padding:6px 8px;font-size:13px" onchange="loanFilters.year=this.value;loanFilters.month='';loanFilters.date='';loanPage=1;renderFriendDetail()">${yearOpts}</select>
        <select class="fi" style="width:110px;padding:6px 8px;font-size:13px" onchange="loanFilters.month=this.value;loanFilters.date='';loanPage=1;renderFriendDetail()">${monthOpts}</select>
        <input class="fi" id="loanDate" type="date" value="${loanFilters.date}" style="width:140px;padding:6px 8px;font-size:13px" onchange="loanFilters.date=this.value;loanFilters.year='';loanFilters.month='';loanPage=1;renderFriendDetail()" placeholder="Exact date">
        <input class="fi" id="loanSearch" type="text" value="${loanFilters.search}" style="width:160px;padding:6px 8px;font-size:13px" oninput="loanFilters.search=this.value;loanPage=1;renderFriendDetail()" placeholder="Search details...">
        <div class="chip-group">
          ${['','paid','received'].map(t=>`<button class="chip ${loanFilters.type===t?'active':''}" onclick="loanFilters.type='${t}';loanPage=1;renderFriendDetail()">${t===''?'All':t==='paid'?'Paid':'Received'}</button>`).join('')}
        </div>
        ${isFiltered ? `<button class="chip" onclick="loanFilters={year:'',month:'',date:'',search:'',type:''};loanPage=1;renderFriendDetail()">Clear</button>` : ''}
      </div>

      ${isFiltered ? `<div style="font-size:12px;color:var(--t3);margin-bottom:8px">Showing ${txns.length} of ${_loanAllTxns.length} transactions &nbsp;|&nbsp; Paid: <span style="color:var(--red)">${fmtCur(fPaid)}</span> &nbsp; Received: <span style="color:var(--green)">${fmtCur(fReceived)}</span></div>` : ''}

      <div class="table-wrap"><table>
        <thead><tr>${th('date','Date')}${th('details','Details')}${th('paid','Paid','right')}${th('received','Received','right')}<th style="width:100px">Actions</th></tr></thead>
        <tbody>${pageTxns.length===0?'<tr><td colspan="5" class="empty-td">No transactions match the filters.</td></tr>':''}
          ${pageTxns.map(t=>`<tr>
            <td>${fmtDate(t.txn_date)}</td><td>${t.details}</td>
            <td class="td-m" style="color:${t.paid>0?'var(--red)':'var(--t3)'}">${t.paid>0?fmtCur(t.paid):'-'}</td>
            <td class="td-m" style="color:${t.received>0?'var(--green)':'var(--t3)'}">${t.received>0?fmtCur(t.received):'-'}</td>
            <td><button class="btn-d" style="color:var(--em)" onclick="showLoanForm(${f.id},${t.id})">Edit</button> <button class="btn-d" onclick="deleteLoan(${t.id})">Del</button></td>
          </tr>`).join('')}
        </tbody>
      </table></div>
      ${totalPages > 1 ? `<div class="pagination">
        <button class="pg-btn" ${loanPage<=1?'disabled':''} onclick="loanGoPage(${loanPage-1})">&larr; Prev</button>
        <div class="pg-info">
          <span class="pg-range">${pageStart+1}&ndash;${Math.min(pageStart+loanPageSize,txns.length)} of ${txns.length}</span>
          <div class="pg-pages">${paginationPages(loanPage,totalPages).map(p=>p==='...'?'<span class="pg-ellipsis">...</span>':`<button class="pg-num ${p===loanPage?'active':''}" onclick="loanGoPage(${p})">${p}</button>`).join('')}</div>
        </div>
        <button class="pg-btn" ${loanPage>=totalPages?'disabled':''} onclick="loanGoPage(${loanPage+1})">Next &rarr;</button>
      </div>` : ''}
    </div>`;

  // Restore focus on search
  const ls = document.getElementById('loanSearch');
  if (ls && document.activeElement?.id === 'loanSearch') ls.focus();
}

function loanToggleSort(col) {
  if (loanSort.col === col) loanSort.dir = loanSort.dir === 'asc' ? 'desc' : 'asc';
  else { loanSort.col = col; loanSort.dir = col === 'date' ? 'desc' : 'asc'; }
  loanPage = 1;
  renderFriendDetail();
}

function loanGoPage(p) {
  loanPage = p;
  renderFriendDetail();
}

async function showLoanForm(friendId, txnId) {
  const isEdit = !!txnId;
  let t = { txn_date: todayStr(), details: '', paid: 0, received: 0 };

  if (isEdit) {
    const data = await api(`/api/loans/${friendId}`);
    const found = (data?.transactions || []).find((x) => String(x.id) === String(txnId));
    if (found) t = found;
  }

  openModal(isEdit ? 'Edit Transaction' : 'Add Transaction', `
    <div class="fg">
      <label class="fl">Date<input class="fi" type="date" id="lDate" value="${normalizeInputDate(t.txn_date) || todayStr()}"></label>
      <label class="fl">Details *<input class="fi" id="lDetails" value="${escHtml(t.details || '')}" placeholder="e.g. Dinner..." autofocus></label>
      <label class="fl">Paid (you gave)<input class="fi" type="number" step="0.01" id="lPaid" value="${t.paid}" placeholder="0.00"></label>
      <label class="fl">Received (you got)<input class="fi" type="number" step="0.01" id="lReceived" value="${t.received}" placeholder="0.00"></label>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveLoan(${friendId},${txnId||'null'})">${isEdit?'Update':'Save'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

async function saveLoan(friendId, txnId) {
  const paid = Number(document.getElementById('lPaid').value || 0);
  const received = Number(document.getElementById('lReceived').value || 0);
  const body = {
    friend_id: friendId,
    txn_date: normalizeInputDate(document.getElementById('lDate').value),
    details: document.getElementById('lDetails').value.trim(),
    paid,
    received,
  };
  if (!body.details) { toast('Enter details', 'warning'); return; }
  if (!body.txn_date) { toast('Select a valid date', 'warning'); return; }
  if (!Number.isFinite(body.paid) || body.paid < 0 || !Number.isFinite(body.received) || body.received < 0) {
    toast('Paid/Received must be 0 or more', 'warning');
    return;
  }
  if (body.paid === 0 && body.received === 0) { toast('Enter paid or received amount', 'warning'); return; }
  if (txnId) await api(`/api/loans/${txnId}`, { method: 'PUT', body });
  else await api('/api/loans', { method: 'POST', body });
  closeModal(); loadFriendDetail(true);
}

async function deleteLoan(id) {
  if (!await confirmDialog('Delete this transaction?')) return;
  await api(`/api/loans/${id}`, { method: 'DELETE' });
  loadFriendDetail(true);
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// DIVIDE EXPENSES
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
let _divFriends = [];       // loaded once, reused in render
let _divEditIdx = null;     // index being edited, null = new
let _divGroups = [];        // saved groups from DB
let _divExpandedId = null;  // which group row is expanded
let _divSharedGroups = [];  // received shared groups
let _divSharedExpandedId = null;
let divideSplitMode = 'equal'; // 'equal'|'percent'|'fraction'|'amount'|'parts'
let divideSplitValues = {};    // personKey â†’ numeric value for non-equal modes

const SPLIT_MODES = [
  { key: 'equal',    label: 'Equal' },
  { key: 'percent',  label: '% Percent' },
  { key: 'fraction', label: 'Fraction' },
  { key: 'amount',   label: 'Direct &#8377;' },
  { key: 'parts',    label: 'Parts/Ratio' },
];

function _normalizeDivideDraftItem(item) {
  if (!item || typeof item !== 'object') return null;
  const personShares = Array.isArray(item.personShares)
    ? item.personShares.map((ps) => ({
        key: String(ps?.key ?? ''),
        name: String(ps?.name ?? ''),
        share: Math.round((Number(ps?.share || 0)) * 100) / 100,
      })).filter((ps) => ps.key && ps.name)
    : [];
  return {
    date: normalizeInputDate(item.date) || todayStr(),
    details: String(item.details || ''),
    amount: Math.round((Number(item.amount || 0)) * 100) / 100,
    paidById: String(item.paidById ?? 'self'),
    paidByName: String(item.paidByName || 'You'),
    splitMode: SPLIT_MODES.some((mode) => mode.key === item.splitMode) ? item.splitMode : 'equal',
    personShares,
    friendIds: Array.isArray(item.friendIds) ? item.friendIds.map((id) => String(id)) : personShares.filter((ps) => ps.key !== 'self').map((ps) => String(ps.key)),
    selfIncluded: Array.isArray(item.personShares) ? personShares.some((ps) => ps.key === 'self') : !!item.selfIncluded,
    friendNames: Array.isArray(item.friendNames) ? item.friendNames.map((name) => String(name)) : personShares.map((ps) => ps.name),
    perPerson: Math.round((Number(item.perPerson || 0)) * 100) / 100,
    ccInfo: item.ccInfo && typeof item.ccInfo === 'object'
      ? {
          cardId: Number(item.ccInfo.cardId) || null,
          discountPct: Number(item.ccInfo.discountPct) || 0,
          cardName: String(item.ccInfo.cardName || ''),
        }
      : null,
  };
}

function _loadDivideDraftItems() {
  try {
    const raw = localStorage.getItem(DIVIDE_DRAFT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(_normalizeDivideDraftItem).filter((item) => item && item.details && item.amount > 0);
  } catch (_) {
    return [];
  }
}

function _rehydrateDivideDraft(force = false) {
  if (!force && Array.isArray(divideItems) && divideItems.length) return divideItems;
  divideItems = _loadDivideDraftItems();
  return divideItems;
}

function _saveDivideDraftItems() {
  try {
    if (!divideItems.length) {
      localStorage.removeItem(DIVIDE_DRAFT_STORAGE_KEY);
      return;
    }
    localStorage.setItem(DIVIDE_DRAFT_STORAGE_KEY, JSON.stringify(divideItems.map(_normalizeDivideDraftItem).filter(Boolean)));
  } catch (_) {}
}

function _selectedPeople() {
  return [...divideSelected].map(id => {
    if (id === 'self') return { key: 'self', name: 'You' };
    const f = _divFriends.find(f => f.id == id);
    return { key: id, name: f?.name || '?' };
  });
}

function _autoFillSplitValues(mode, people, amt) {
  const values = {};
  const n = people.length;
  if (n === 0) return values;
  if (mode === 'percent') {
    const share = Math.floor(100 / n);
    const rem = 100 - share * n;
    people.forEach((p, i) => { values[p.key] = i === 0 ? share + rem : share; });
  } else if (mode === 'fraction') {
    people.forEach(p => { values[p.key] = parseFloat((1 / n).toFixed(4)); });
  } else if (mode === 'amount') {
    const share = Math.floor((amt / n) * 100) / 100;
    const rem = Math.round((amt - share * n) * 100) / 100;
    people.forEach((p, i) => { values[p.key] = i === 0 ? Math.round((share + rem) * 100) / 100 : share; });
  } else if (mode === 'parts') {
    people.forEach(p => { values[p.key] = 1; });
  }
  return values;
}

function _restoreSplitValues(mode, personShares, amt) {
  const values = {};
  if (!Array.isArray(personShares) || !personShares.length || !amt || mode === 'equal') return values;
  personShares.forEach((ps) => {
    const key = String(ps.key);
    const share = parseFloat(ps.share) || 0;
    if (mode === 'percent') values[key] = Math.round((share / amt) * 10000) / 100;
    else if (mode === 'fraction') values[key] = Math.round((share / amt) * 10000) / 10000;
    else if (mode === 'amount') values[key] = share;
    else if (mode === 'parts') values[key] = share;
  });
  return values;
}

function _normalizeStoredSplitValues(mode, rawValues, people = []) {
  if (!rawValues || typeof rawValues !== 'object' || mode === 'equal' || mode === 'settlement') return null;
  const allowedKeys = new Set((people || []).map((person) => String(person?.key || '')).filter(Boolean));
  const values = Object.entries(rawValues).reduce((acc, [key, value]) => {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey || (allowedKeys.size && !allowedKeys.has(normalizedKey))) return acc;
    if (mode === 'percent') acc[normalizedKey] = Math.round((parseFloat(value) || 0) * 100) / 100;
    else if (mode === 'fraction') acc[normalizedKey] = Math.round((parseFloat(value) || 0) * 10000) / 10000;
    else acc[normalizedKey] = Math.round((parseFloat(value) || 0) * 100) / 100;
    return acc;
  }, {});
  return Object.keys(values).length ? values : null;
}

function computeShares(amt, mode, people, values) {
  if (people.length === 0) return { valid: false, error: 'No people selected', shares: [] };
  const n = people.length;
  if (mode === 'equal') {
    const pp = Math.round((amt / n) * 100) / 100;
    return { valid: true, error: null, shares: people.map(p => ({ key: p.key, name: p.name, share: pp })) };
  }
  if (mode === 'percent') {
    const total = people.reduce((s, p) => s + (parseFloat(values[p.key]) || 0), 0);
    if (Math.abs(total - 100) > 0.01) return { valid: false, error: `% total is ${total.toFixed(1)}%, must be 100%`, shares: [] };
    return { valid: true, error: null, shares: people.map(p => ({ key: p.key, name: p.name, share: Math.round(amt * (parseFloat(values[p.key]) / 100) * 100) / 100 })) };
  }
  if (mode === 'fraction') {
    const total = people.reduce((s, p) => s + (parseFloat(values[p.key]) || 0), 0);
    if (Math.abs(total - 1) > 0.001) return { valid: false, error: `Fractions total is ${total.toFixed(4)}, must equal 1.0`, shares: [] };
    return { valid: true, error: null, shares: people.map(p => ({ key: p.key, name: p.name, share: Math.round(amt * (parseFloat(values[p.key]) || 0) * 100) / 100 })) };
  }
  if (mode === 'amount') {
    const total = people.reduce((s, p) => s + (parseFloat(values[p.key]) || 0), 0);
    if (Math.abs(total - amt) > 0.01) return { valid: false, error: `Sum is ${fmtCur(total)}, must equal ${fmtCur(amt)}`, shares: [] };
    return { valid: true, error: null, shares: people.map(p => ({ key: p.key, name: p.name, share: parseFloat(values[p.key]) || 0 })) };
  }
  if (mode === 'parts') {
    const totalParts = people.reduce((s, p) => s + (parseFloat(values[p.key]) || 0), 0);
    if (totalParts <= 0) return { valid: false, error: 'Total parts must be > 0', shares: [] };
    return { valid: true, error: null, shares: people.map(p => ({ key: p.key, name: p.name, share: Math.round(amt * ((parseFloat(values[p.key]) || 0) / totalParts) * 100) / 100 })) };
  }
  return { valid: false, error: 'Unknown mode', shares: [] };
}

function selectSplitMode(mode) {
  divideSplitMode = mode;
  divideSplitValues = {};
  const amt = parseFloat(document.getElementById('dAmount')?.value || 0);
  const people = _selectedPeople();
  if (people.length > 0 && amt > 0) divideSplitValues = _autoFillSplitValues(mode, people, amt);
  // Update chip styles
  document.querySelectorAll('.split-mode-chip').forEach(c => c.classList.toggle('active', c.dataset.mode === mode));
  updateDivSplitInputs();
}

async function loadDivide() {
  _rehydrateDivideDraft(true);
  const [fData, dData, sharedData] = await Promise.all([api('/api/friends'), api('/api/divide'), api('/api/divide/shared')]);
  _divFriends = fData?.friends || [];
  _divGroups = dData?.groups || [];
  _divSharedGroups = sharedData?.groups || [];
  renderDivide();
}

async function renderDivide() {
  _rehydrateDivideDraft();
  await getCcCardsForForm();
  const friends = _divFriends;
  const editItem = _divEditIdx !== null ? divideItems[_divEditIdx] : null;

  // â”€â”€ Form â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const paidByChips = [
    `<button class="chip ${dividePaidBy==='self'?'active':''}" onclick="selectPaidBy(this,'self')">You</button>`,
    ...friends.map(f => `<button class="chip ${dividePaidBy==f.id?'active':''}" onclick="selectPaidBy(this,'${f.id}')">${f.name}</button>`)
  ].join('');

  const friendChips = [
    `<button class="fr-chip ${divideSelected.has('self')?'sel':''}" onclick="toggleDivFriend('self')">
      <span class="cbox ${divideSelected.has('self')?'chk':''}">${divideSelected.has('self')?'&#10003;':''}</span>You
    </button>`,
    ...friends.map(f => `<button class="fr-chip ${divideSelected.has(String(f.id))?'sel':''}" onclick="toggleDivFriend(${f.id})">
        <span class="cbox ${divideSelected.has(String(f.id))?'chk':''}">${divideSelected.has(String(f.id))?'&#10003;':''}</span>${f.name}
      </button>`)
  ].join('');

  const splitModeChips = SPLIT_MODES.map(m =>
    `<button class="chip split-mode-chip ${divideSplitMode===m.key?'active':''}" data-mode="${m.key}" onclick="selectSplitMode('${m.key}')">${m.label}</button>`
  ).join('');

  // â”€â”€ Items table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let itemsTable = '';
  if (divideItems.length > 0) {
    const rows = divideItems.map((item, i) => {
      const editing = _divEditIdx === i;
      const modeLabel = item.splitMode && item.splitMode !== 'equal' ? ` <span style="font-size:10px;color:var(--t3)">(${item.splitMode})</span>` : '';
      const ccBadge = item.ccInfo ? ` <span style="font-size:10px;background:var(--blue-l);color:var(--blue);border-radius:99px;padding:1px 7px;font-weight:600">CC ${item.ccInfo.cardName}</span>` : '';
      return `<tr style="${editing ? 'background:var(--blue-l)' : ''}">
        <td>${fmtDate(item.date)}</td>
        <td>${item.details}${ccBadge}</td>
        <td style="font-weight:600">${item.paidByName}</td>
        <td class="td-m">${fmtCur(item.amount)}${modeLabel}</td>
        <td style="font-size:12px;color:var(--t2)">${item.friendNames.join(', ')}</td>
        <td>
          <button class="btn-d" style="color:var(--em)" onclick="editDivItem(${i})">Edit</button>
          <button class="btn-d" onclick="removeDivItem(${i})">Del</button>
        </td>
      </tr>`;
    }).join('');

    const totAmt = divideItems.reduce((s,i) => s+i.amount, 0);
    itemsTable = `
      <div style="margin-top:20px">
        <div style="font-size:14px;font-weight:700;margin-bottom:10px">Items Added
          <span style="font-size:12px;font-weight:400;color:var(--t3);margin-left:8px">Total: <b style="color:var(--t1)">${fmtCur(totAmt)}</b></span>
          <button class="btn btn-g btn-sm" style="float:right" onclick="clearDivForm()">Clear All</button>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Date</th><th>Details</th><th>Paid By</th><th class="td-m">Amount</th><th>Divide Among</th><th style="width:90px">Actions</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
      </div>`;
  }

  // â”€â”€ Summary table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let summaryTable = '';
  if (divideItems.length > 0) {
    // Collect all participants (each unique friendId that appears in any item)
    const peopleMap = {}; // friendId/key â†’ { name, totalShare, totalGave }

    divideItems.forEach(item => {
      // Use personShares for accurate per-person amounts (supports all split modes)
      if (item.personShares && item.personShares.length > 0) {
        item.personShares.forEach(ps => {
          if (!peopleMap[ps.key]) peopleMap[ps.key] = { name: ps.name, totalShare: 0, totalGave: 0 };
          peopleMap[ps.key].totalShare += ps.share;
        });
      } else {
        // Fallback for legacy items without personShares
        item.friendIds.forEach(fid => {
          if (!peopleMap[fid]) {
            const fn = friends.find(f => f.id == fid);
            peopleMap[fid] = { name: fn?.name || '?', totalShare: 0, totalGave: 0 };
          }
          peopleMap[fid].totalShare += item.perPerson;
        });
        if (item.selfIncluded) {
          if (!peopleMap['self']) peopleMap['self'] = { name: 'You', totalShare: 0, totalGave: 0 };
          peopleMap['self'].totalShare += item.perPerson;
        }
      }
      // Track who paid
      const payerKey = item.paidById;
      if (payerKey !== undefined && payerKey !== null) {
        if (!peopleMap[payerKey]) {
          const fn = payerKey === 'self' ? { name: 'You' } : friends.find(f => f.id == payerKey);
          peopleMap[payerKey] = { name: fn?.name || '?', totalShare: 0, totalGave: 0 };
        }
        peopleMap[payerKey].totalGave += item.amount;
      }
    });

    // Sort: self first, then friends
    const entries = Object.entries(peopleMap).sort(([a],[b]) => a === 'self' ? -1 : b === 'self' ? 1 : 0);
    const summaryRows = entries.map(([key, p]) => {
      const isSelf = key === 'self';
      // For self: pending = totalGave - totalShare (positive = you overpaid, negative = you owe net)
      // For others: pending = totalShare - totalGave (positive = they owe you, negative = you owe them)
      const pending = isSelf
        ? p.totalGave - p.totalShare
        : p.totalShare - p.totalGave;
      const pendingColor = pending > 0.005 ? 'var(--green)' : pending < -0.005 ? 'var(--red)' : 'var(--t3)';
      const pendingLabel = isSelf
        ? (pending > 0.005 ? `+${fmtCur(pending)} net paid` : pending < -0.005 ? `${fmtCur(Math.abs(pending))} net owe` : 'Settled')
        : (pending > 0.005 ? `${fmtCur(pending)} owes you` : pending < -0.005 ? `${fmtCur(Math.abs(pending))} you owe` : 'Settled');
      return `<tr style="${isSelf ? 'background:var(--blue-l);font-style:italic' : ''}">
        <td style="font-weight:600">${p.name}${isSelf ? ' (me)' : ''}</td>
        <td class="td-m">${p.totalShare > 0 ? fmtCur(p.totalShare) : '-'}</td>
        <td class="td-m" style="color:var(--green)">${p.totalGave > 0 ? fmtCur(p.totalGave) : '-'}</td>
        <td class="td-m" style="font-weight:600;color:${pendingColor}">${pendingLabel}</td>
      </tr>`;
    }).join('');

    if (entries.length > 0) {
      summaryTable = `
        <div style="margin-top:20px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
            <div style="font-size:14px;font-weight:700">Settlement Summary</div>
            <button class="btn btn-p btn-sm" onclick="showSaveDivideModal()">Save to Database</button>
          </div>
          <div class="table-wrap"><table>
            <thead><tr><th>Name</th><th class="td-m">Total Had to Pay</th><th class="td-m">They Gave</th><th class="td-m">Pending</th></tr></thead>
            <tbody>${summaryRows}</tbody>
          </table></div>
        </div>`;
    }
  }

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div style="font-size:20px;font-weight:700;margin-bottom:16px">Split Expenses</div>
      <div class="card">
        <div class="card-title">${_divEditIdx !== null ? 'Edit Item' : 'Add Item'}</div>
        <div class="fg">
          <label class="fl">Date<input class="fi" type="date" id="dDate" value="${editItem?.date || todayStr()}"></label>
          <label class="fl">Amount (&#8377;)<input class="fi" type="number" step="0.01" id="dAmount" value="${editItem?.amount || ''}" placeholder="0.00" oninput="updateDivSplitInputs();divCcPreview()"></label>
          <label class="fl full">Details *<input class="fi" id="dDetails" value="${editItem?.details || ''}" placeholder="e.g. Dinner at restaurant..."></label>
        </div>
        <div style="margin-bottom:12px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:8px">Paid By</div>
          <div id="paidByChips">${paidByChips}</div>
        </div>
        <div style="margin-bottom:12px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:8px">Divide Between</div>
          <div id="divideFriends">${friendChips}</div>
        </div>
        <div style="margin-bottom:12px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">Split Mode</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">${splitModeChips}</div>
        </div>
        <div id="divSplitInputs"></div>
        ${dividePaidBy === 'self' ? `<div id="divCcWrap">${_buildDivCcSection(editItem?.ccInfo)}</div>` : '<div id="divCcWrap"></div>'}
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn btn-p" onclick="addDivItem()">${_divEditIdx !== null ? 'Update Item' : 'Add Item'}</button>
          ${_divEditIdx !== null ? `<button class="btn btn-g" onclick="_divEditIdx=null;divideSelected=new Set();dividePaidBy='self';renderDivide()">Cancel Edit</button>` : ''}
        </div>
      </div>
      ${itemsTable}
      ${summaryTable}
      ${renderDivHistory()}
      ${renderSharedDivHistory()}
    </div>`;

  updateDivSplitInputs();
}

// Build sessions: group by session_id; legacy rows (no session_id) are individual sessions
function _buildSessions() {
  const sessions = [];
  const seen = {};
  for (const g of _divGroups) {
    const key = g.session_id || `_solo_${g.id}`;
    if (!seen[key]) {
      seen[key] = { key, heading: g.heading || g.details, date: g.divide_date, items: [] };
      sessions.push(seen[key]);
    }
    seen[key].items.push(g);
  }
  return sessions;
}

// Render the split breakdown table for one group item
function _splitBreakdownTable(g) {
  const splits = g.splits || [];
  const friendsTotal = splits.reduce((s, x) => s + x.share_amount, 0);
  const myShare = Math.round((g.total_amount - friendsTotal) * 100) / 100;
  const paidByYou = g.paid_by === 'You';
  const allP = [...splits.map(s => ({ name: s.friend_name, share: s.share_amount, isMe: false }))];
  if (myShare > 0.005) allP.unshift({ name: 'You (me)', share: myShare, isMe: true });
  return `
    <table style="width:100%;font-size:12px;margin-top:6px">
      <thead><tr style="background:transparent">
        <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t2)">Person</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Share</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Paid Upfront</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Owes / Gets Back</th>
      </tr></thead>
      <tbody>
        ${allP.map(p => {
          const isPayer = (p.isMe && paidByYou) || (!p.isMe && g.paid_by === p.name);
          const paidUp = isPayer ? g.total_amount : 0;
          const net = p.share - paidUp;
          const netLabel = Math.abs(net) < 0.005 ? `<span style="color:var(--t3)">Settled</span>`
            : net > 0 ? `<span style="color:var(--red)">Owes ${fmtCur(net)}</span>`
            : `<span style="color:var(--green)">Gets back ${fmtCur(Math.abs(net))}</span>`;
          return `<tr style="border-top:1px solid var(--border-l);${p.isMe?'background:var(--blue-l);font-style:italic':''}">
            <td style="padding:5px 8px;font-weight:${p.isMe?'700':'500'}">${p.name}</td>
            <td style="padding:5px 8px;text-align:right;font-family:var(--mono)">${fmtCur(p.share)}</td>
            <td style="padding:5px 8px;text-align:right;font-family:var(--mono);color:var(--green)">${isPayer ? fmtCur(paidUp) : '-'}</td>
            <td style="padding:5px 8px;text-align:right">${netLabel}</td>
          </tr>`;
        }).join('')}
      </tbody>
      <tfoot><tr style="border-top:2px solid var(--border);font-weight:700">
        <td style="padding:5px 8px">Total</td>
        <td style="padding:5px 8px;text-align:right;font-family:var(--mono)">${fmtCur(g.total_amount)}</td>
        <td style="padding:5px 8px;text-align:right;font-family:var(--mono);color:var(--green)">${fmtCur(g.total_amount)}</td>
        <td></td>
      </tr></tfoot>
    </table>`;
}

function _buildDivGroupRows() {
  const sessions = _buildSessions();
  return sessions.map(sess => {
    const isOpen = _divExpandedId === sess.key;
    const sessionTotal = sess.items.reduce((s, g) => s + g.total_amount, 0);
    const isSingle = sess.items.length === 1;

    const expandDetail = isOpen ? `
      <tr>
        <td colspan="5" style="padding:0">
          <div style="padding:14px 16px 18px;background:var(--bg-alt);border-bottom:1px solid var(--border)">
            ${sess.items.map(g => `
              <div style="margin-bottom:${sess.items.length > 1 ? '18px' : '0'}">
                ${sess.items.length > 1 ? `
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                    <div style="font-size:12px;font-weight:600;color:var(--t1)">${g.details}
                      <span style="font-size:11px;font-weight:400;color:var(--t3);margin-left:6px">Paid by ${g.paid_by} &middot; ${fmtDate(g.divide_date)} &middot; ${fmtCur(g.total_amount)}</span>
                    </div>
                    <button class="btn-d" style="color:var(--red);font-size:11px" onclick="deleteDivGroup(${g.id})">Del</button>
                  </div>` : `
                  <div style="font-size:11px;font-weight:600;color:var(--t2);margin-bottom:6px;letter-spacing:.4px">SPLIT BREAKDOWN</div>`}
                ${_splitBreakdownTable(g)}
              </div>`).join('')}
          </div>
        </td>
      </tr>` : '';

    const toggle = `_divExpandedId=${isOpen ? 'null' : `'${sess.key}'`};document.getElementById('divHistoryBody').innerHTML=_buildDivGroupRows().join('')`;
    const deleteBtn = isSingle
      ? `<button class="btn-d" style="color:var(--red)" onclick="deleteDivGroup(${sess.items[0].id})">Del</button>`
      : `<button class="btn-d" style="color:var(--red)" onclick="deleteSession('${sess.key}')">Del All</button>`;
    const participantFriends = _getSessionParticipantFriends(sess.key);
    const linkedParticipants = participantFriends.filter((friend) => friend.linked_user_id);
    const sharedFriendIds = [...new Set(sess.items.flatMap((group) => (group.shared_targets || []).map((target) => Number(target.friend_id)).filter((id) => Number.isFinite(id) && id > 0)))];
    const shareBtn = linkedParticipants.length
      ? `<button class="btn-d" style="color:var(--blue)" onclick="event.stopPropagation();showDivideShareModal('${sess.key}')">${sharedFriendIds.length ? `Shared (${sharedFriendIds.length})` : 'Share'}</button>`
      : `<span style="font-size:11px;color:var(--t3);margin-right:6px">No linked friends</span>`;

    return `<tr style="cursor:pointer" onclick="${toggle}">
        <td>${fmtDate(sess.date)}</td>
        <td style="font-weight:600">${sess.heading || sess.items[0].details}${sess.items.length > 1 ? ` <span style="font-size:11px;font-weight:400;color:var(--t3)">(${sess.items.length} items)</span>` : ''}</td>
        <td style="color:var(--t2);font-size:13px">${isSingle ? sess.items[0].paid_by : [...new Set(sess.items.map(g=>g.paid_by))].join(', ')}</td>
        <td class="td-m" style="font-weight:600">${fmtCur(sessionTotal)}</td>
        <td style="text-align:right;white-space:nowrap">
          <span style="color:var(--t3);font-size:13px;margin-right:8px">${isOpen ? '-' : '+'}</span>
          ${shareBtn}
          <button class="btn-d" style="color:var(--t2)" onclick="event.stopPropagation();downloadSplitSessionPdf('${sess.key}')">PDF</button>
          ${deleteBtn}
        </td>
      </tr>${expandDetail}`;
  });
}

function _getSessionParticipantFriends(sessionKey) {
  const groups = _divGroups.filter((g) => (g.session_id || `_solo_${g.id}`) === sessionKey);
  const friendIds = [...new Set(groups.flatMap((g) => (g.splits || []).map((split) => Number(split.friend_id)).filter((id) => Number.isFinite(id) && id > 0)))];
  return friendIds
    .map((friendId) => _divFriends.find((friend) => Number(friend.id) === Number(friendId)))
    .filter(Boolean);
}

async function showDivideShareModal(sessionKey) {
  const friends = _getSessionParticipantFriends(sessionKey);
  const linkedFriends = friends.filter((friend) => friend.linked_user_id);
  const groups = _divGroups.filter((g) => (g.session_id || `_solo_${g.id}`) === sessionKey);
  const sharedFriendIds = [...new Set(groups.flatMap((group) => (group.shared_targets || []).map((target) => Number(target.friend_id)).filter((id) => Number.isFinite(id) && id > 0)))];
  const friendRows = linkedFriends.map((friend) => `
    <label style="display:flex;align-items:flex-start;gap:8px;padding:8px 0;border-top:1px solid var(--br)">
      <input type="checkbox" class="divide-share-friend" value="${friend.id}" ${sharedFriendIds.includes(Number(friend.id)) ? 'checked' : ''}>
      <span style="flex:1">
        <span style="font-size:13px;font-weight:600;color:var(--t1)">${escHtml(friend.name)}</span>
        <span style="display:block;font-size:11px;color:var(--t3);margin-top:2px">Linked to ${escHtml(friend.linked_user_display_name || friend.linked_user_username || 'app user')}${friend.linked_user_username ? ` (@${escHtml(friend.linked_user_username)})` : ''}</span>
      </span>
    </label>`).join('');
  const unlinkedCount = friends.length - linkedFriends.length;
  openModal('Share Saved Split', `
    <div style="font-size:13px;color:var(--t2);margin-bottom:14px">Choose which linked friends should receive this saved split session in their profile. They can view the breakdown and hide it from their side whenever they want.</div>
    ${linkedFriends.length ? `
      <div style="border:1px solid var(--br);border-radius:12px;padding:0 12px;background:var(--bg2)">
        ${friendRows}
      </div>` : `<div style="background:var(--bg2);border-radius:10px;padding:12px;font-size:12px;color:var(--t2)">No linked participant friends found for this session yet.</div>`}
    ${unlinkedCount > 0 ? `<div style="font-size:12px;color:var(--t3);margin-top:10px">${unlinkedCount} participant${unlinkedCount !== 1 ? 's are' : ' is'} not linked to an app account yet, so sharing is not available for them.</div>` : ''}
    <div class="fa" style="margin-top:18px">
      <button class="btn btn-p" onclick="saveDivideShareSession('${String(sessionKey).replace(/'/g, "\\'")}')">Save Sharing</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

async function saveDivideShareSession(sessionKey) {
  const friendIds = [...document.querySelectorAll('.divide-share-friend:checked')].map((input) => Number(input.value)).filter((id) => Number.isFinite(id) && id > 0);
  const res = await api('/api/divide/share-session', { method: 'POST', body: { session_key: sessionKey, friend_ids: friendIds } });
  if (res?.success) {
    closeModal();
    const dData = await api('/api/divide');
    _divGroups = dData?.groups || [];
    _refreshDivHistory();
    toast(friendIds.length ? 'Split session sharing updated' : 'Split session unshared', 'success');
  } else {
    toast(res?.error || 'Failed to save sharing', 'error');
  }
}

async function deleteDivGroup(id) {
  if (!await confirmDialog('Delete this item?')) return;
  const res = await api(`/api/divide/${id}`, { method: 'DELETE' });
  if (res?.success) {
    _divGroups = _divGroups.filter(g => g.id !== id);
    _refreshDivHistory();
    toast('Item deleted', 'success');
  } else {
    toast(res?.error || 'Delete failed', 'error');
  }
}

async function deleteSession(sessionKey) {
  const items = _divGroups.filter(g => (g.session_id || `_solo_${g.id}`) === sessionKey);
  if (!await confirmDialog(`Delete all ${items.length} items in this session?`)) return;
  for (const g of items) await api(`/api/divide/${g.id}`, { method: 'DELETE' });
  _divGroups = _divGroups.filter(g => (g.session_id || `_solo_${g.id}`) !== sessionKey);
  _refreshDivHistory();
  toast(`${items.length} item(s) deleted`, 'success');
}

function _refreshDivHistory() {
  if (_divExpandedId) {
    const stillExists = _divGroups.some(g => (g.session_id || `_solo_${g.id}`) === _divExpandedId);
    if (!stillExists) _divExpandedId = null;
  }
  const body = document.getElementById('divHistoryBody');
  if (body) body.innerHTML = _buildDivGroupRows().join('');
  const lbl = document.querySelector('#divHistorySection .div-hist-count');
  if (lbl) lbl.textContent = `${_buildSessions().length} session${_buildSessions().length !== 1 ? 's' : ''}, ${_divGroups.length} item${_divGroups.length !== 1 ? 's' : ''}`;
}

function renderDivHistory() {
  const sessions = _buildSessions();
  return `
    <div style="margin-top:28px" id="divHistorySection">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <div style="font-size:14px;font-weight:700">Saved Splits History
          <span class="div-hist-count" style="font-size:12px;font-weight:400;color:var(--t3);margin-left:8px">${sessions.length} session${sessions.length !== 1 ? 's' : ''}, ${_divGroups.length} item${_divGroups.length !== 1 ? 's' : ''}</span>
        </div>
        <button class="btn btn-s btn-sm" onclick="downloadSplitHistoryPdf()">PDF</button>
      </div>
      ${_divGroups.length ? `
      <div class="table-wrap"><table>
        <thead><tr>
          <th>Date</th><th>Heading / Details</th><th>Paid By</th>
          <th class="td-m">Total</th><th style="width:110px;text-align:right"></th>
        </tr></thead>
        <tbody id="divHistoryBody">${_buildDivGroupRows().join('')}</tbody>
      </table></div>` : `
      <div class="card" style="text-align:center;color:var(--t3);padding:24px 18px">
        No saved split history yet.
      </div>`}
    </div>`;
}

function _buildSharedSessions() {
  const sessions = [];
  const seen = {};
  for (const group of _divSharedGroups) {
    const sessionKey = group.session_id || `_solo_${group.id}`;
    const key = `${group.owner_user_id}:${sessionKey}`;
    if (!seen[key]) {
      seen[key] = {
        key,
        session_key: sessionKey,
        owner_user_id: Number(group.owner_user_id),
        owner_name: group.owner_name,
        heading: group.heading || group.details,
        date: group.divide_date,
        items: [],
      };
      sessions.push(seen[key]);
    }
    seen[key].items.push(group);
  }
  return sessions;
}

function _sharedSessionTotal(session) {
  return session.items.reduce((sum, item) => sum + Number(item.total_amount || 0), 0);
}

function _sharedSessionSummaryRows(session) {
  const totals = new Map();
  session.items.forEach((group) => {
    _sharedDividePersonRows(group).forEach((person) => {
      const key = String(person.name || '');
      const current = totals.get(key) || { name: person.name, share: 0, paid: 0, isTarget: false };
      current.share += Number(person.share || 0);
      current.paid += Number(person.paid || 0);
      current.isTarget = current.isTarget || !!person.isTarget;
      totals.set(key, current);
    });
  });
  return [...totals.values()];
}

function _sharedSplitBreakdownTable(group) {
  const rows = _sharedDividePersonRows(group);
  return `
    <table style="width:100%;font-size:12px;margin-top:6px">
      <thead><tr style="background:transparent">
        <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t2)">Person</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Share</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Paid Upfront</th>
        <th style="text-align:right;padding:4px 8px;font-size:11px;color:var(--t2)">Owes / Gets Back</th>
      </tr></thead>
      <tbody>
        ${rows.map((person) => {
          const net = Number(person.share || 0) - Number(person.paid || 0);
          const netLabel = Math.abs(net) < 0.005 ? `<span style="color:var(--t3)">Settled</span>`
            : net > 0 ? `<span style="color:var(--red)">Owes ${fmtCur(net)}</span>`
            : `<span style="color:var(--green)">Gets back ${fmtCur(Math.abs(net))}</span>`;
          return `<tr style="border-top:1px solid var(--border-l);${person.isTarget ? 'background:var(--blue-l);font-style:italic' : ''}">
            <td style="padding:5px 8px;font-weight:${person.isTarget ? '700' : '500'}">${escHtml(person.name)}${person.isTarget ? ' (you)' : ''}</td>
            <td style="padding:5px 8px;text-align:right;font-family:var(--mono)">${fmtCur(person.share || 0)}</td>
            <td style="padding:5px 8px;text-align:right;font-family:var(--mono);color:var(--green)">${person.paid ? fmtCur(person.paid) : '-'}</td>
            <td style="padding:5px 8px;text-align:right">${netLabel}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

function _buildSharedGroupRows() {
  const sessions = _buildSharedSessions();
  return sessions.map((session) => {
    const isOpen = _divSharedExpandedId === session.key;
    const total = _sharedSessionTotal(session);
    const paidByText = [...new Set(session.items.map((item) => item.paid_by))].join(', ');
    const expandDetail = isOpen ? `
      <tr>
        <td colspan="5" style="padding:0">
          <div style="padding:14px 16px 18px;background:var(--bg-alt);border-bottom:1px solid var(--border)">
            ${session.items.map((group) => `
              <div style="margin-bottom:${session.items.length > 1 ? '18px' : '0'}">
                ${session.items.length > 1 ? `
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                    <div style="font-size:12px;font-weight:600;color:var(--t1)">${escHtml(group.details)}
                      <span style="font-size:11px;font-weight:400;color:var(--t3);margin-left:6px">Shared by ${escHtml(session.owner_name || 'Unknown')} · Paid by ${escHtml(group.paid_by || 'Unknown')} · ${fmtDate(group.divide_date)} · ${fmtCur(group.total_amount || 0)}</span>
                    </div>
                  </div>` : `
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                    <div style="font-size:11px;font-weight:600;color:var(--t2);letter-spacing:.4px">SHARED SPLIT BREAKDOWN</div>
                    <button class="btn-d" style="color:var(--red);font-size:11px" onclick="hideSharedDivideSession(${session.owner_user_id}, '${String(session.session_key).replace(/'/g, "\\'")}')">Hide</button>
                  </div>`}
                ${_sharedSplitBreakdownTable(group)}
              </div>`).join('')}
            <div style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px">
              <div style="font-size:12px;font-weight:700;color:var(--t2);margin-bottom:8px;letter-spacing:.3px">SESSION TOTAL</div>
              <div class="table-wrap"><table>
                <thead><tr><th>Name</th><th class="td-m">Share</th><th class="td-m">Paid</th><th class="td-m">Difference</th></tr></thead>
                <tbody>
                  ${_sharedSessionSummaryRows(session).map((person) => {
                    const net = Number(person.share || 0) - Number(person.paid || 0);
                    const diffLabel = Math.abs(net) < 0.005 ? 'Settled' : net > 0 ? `Owes ${fmtCur(net)}` : `Owed ${fmtCur(Math.abs(net))}`;
                    const diffColor = Math.abs(net) < 0.005 ? 'var(--t3)' : net > 0 ? 'var(--red)' : 'var(--green)';
                    return `<tr${person.isTarget ? ' style="font-weight:700"' : ''}>
                      <td>${escHtml(person.name)}${person.isTarget ? ' (you)' : ''}</td>
                      <td class="td-m">${fmtCur(person.share || 0)}</td>
                      <td class="td-m">${person.paid ? fmtCur(person.paid) : '-'}</td>
                      <td class="td-m" style="color:${diffColor}">${diffLabel}</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table></div>
            </div>
          </div>
        </td>
      </tr>` : '';
    const toggle = `_divSharedExpandedId=${isOpen ? 'null' : `'${session.key}'`};document.getElementById('divSharedHistoryBody').innerHTML=_buildSharedGroupRows().join('')`;
    return `<tr style="cursor:pointer" onclick="${toggle}">
      <td>${fmtDate(session.date)}</td>
      <td style="font-weight:600">${escHtml(session.heading || 'Shared split')}${session.items.length > 1 ? ` <span style="font-size:11px;font-weight:400;color:var(--t3)">(${session.items.length} items)</span>` : ''}</td>
      <td style="color:var(--t2);font-size:13px">${escHtml(session.owner_name || 'Unknown')} · ${escHtml(paidByText)}</td>
      <td class="td-m" style="font-weight:600">${fmtCur(total)}</td>
      <td style="text-align:right;white-space:nowrap">
        <span style="color:var(--t3);font-size:13px;margin-right:8px">${isOpen ? '-' : '+'}</span>
        <button class="btn-d" style="color:var(--red)" onclick="event.stopPropagation();hideSharedDivideSession(${session.owner_user_id}, '${String(session.session_key).replace(/'/g, "\\'")}')">Hide</button>
      </td>
    </tr>${expandDetail}`;
  });
}

function renderSharedDivHistory() {
  const sessions = _buildSharedSessions();
  return `
    <div style="margin-top:28px" id="divSharedHistorySection">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <div style="font-size:14px;font-weight:700">Shared Split Details
          <span class="div-shared-count" style="font-size:12px;font-weight:400;color:var(--t3);margin-left:8px">${sessions.length} session${sessions.length !== 1 ? 's' : ''}, ${_divSharedGroups.length} item${_divSharedGroups.length !== 1 ? 's' : ''}</span>
        </div>
      </div>
      ${_divSharedGroups.length ? `
      <div class="table-wrap"><table>
        <thead><tr>
          <th>Date</th><th>Heading / Details</th><th>Shared By</th>
          <th class="td-m">Total</th><th style="width:110px;text-align:right"></th>
        </tr></thead>
        <tbody id="divSharedHistoryBody">${_buildSharedGroupRows().join('')}</tbody>
      </table></div>` : `
      <div class="card" style="text-align:center;color:var(--t3);padding:24px 18px">
        No shared split details yet.
      </div>`}
    </div>`;
}

function selectPaidBy(btn, id) {
  dividePaidBy = id;
  document.querySelectorAll('#paidByChips .chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  updateDivSplitInputs();
  // Show CC section only when "You" paid
  const wrap = document.getElementById('divCcWrap');
  if (wrap) wrap.innerHTML = id === 'self' ? _buildDivCcSection() : '';
}

function toggleDivFriend(id) {
  const key = String(id);
  // Toggle selection
  if (divideSelected.has(key)) divideSelected.delete(key);
  else divideSelected.add(key);
  // Update chip DOM
  const container = document.getElementById('divideFriends');
  if (container) {
    container.querySelectorAll('.fr-chip').forEach(btn => {
      // Extract id from onclick attribute
      const match = btn.getAttribute('onclick')?.match(/toggleDivFriend\((.+?)\)/);
      if (!match) return;
      const rawId = match[1].trim();
      const chipId = rawId === "'self'" ? 'self' : String(parseInt(rawId, 10));
      const sel = divideSelected.has(chipId);
      btn.classList.toggle('sel', sel);
      const cbox = btn.querySelector('.cbox');
      if (cbox) { cbox.classList.toggle('chk', sel); cbox.innerHTML = sel ? '&#10003;' : ''; }
    });
  }
  // Reset split values when people change
  divideSplitValues = {};
  const amt = parseFloat(document.getElementById('dAmount')?.value || 0);
  const people = _selectedPeople();
  if (people.length > 0 && amt > 0 && divideSplitMode !== 'equal') divideSplitValues = _autoFillSplitValues(divideSplitMode, people, amt);
  updateDivSplitInputs();
}

function updateDivSplitInputs() {
  const el = document.getElementById('divSplitInputs');
  if (!el) return;
  const amt = parseFloat(document.getElementById('dAmount')?.value || 0);
  const people = _selectedPeople();
  if (people.length === 0 || amt <= 0) { el.innerHTML = ''; return; }

  if (divideSplitMode === 'equal') {
    const pp = Math.round((amt / people.length) * 100) / 100;
    el.innerHTML = `<div class="preview-box" style="margin-bottom:12px">Split equally among <b>${people.length}</b> people &middot; Per person: <b>${fmtCur(pp)}</b></div>`;
    return;
  }

  const hints = { percent: '(%, total must be 100)', fraction: '(fraction, total must be 1.0)', amount: '(&#8377;, total must match)', parts: '(ratio, proportional)' };
  const rows = people.map(p => {
    const val = divideSplitValues[p.key] !== undefined ? divideSplitValues[p.key] : '';
    return `<tr>
      <td style="padding:4px 8px">${p.name}</td>
      <td style="padding:4px 8px"><input type="number" step="any" data-pkey="${p.key}" style="width:90px;padding:4px 6px;border:1px solid var(--br);border-radius:4px;background:var(--bg2);color:var(--t1)" value="${val}" oninput="onSplitInput(this,'${p.key}')"></td>
    </tr>`;
  }).join('');

  const { valid, error } = computeShares(amt, divideSplitMode, people, divideSplitValues);
  const statusHtml = valid
    ? `<span style="color:var(--green);font-weight:600">&#10003; Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>`;

  el.innerHTML = `
    <div style="margin-bottom:12px">
      <div style="font-size:12px;color:var(--t2);margin-bottom:6px">Enter values per person ${hints[divideSplitMode] || ''}</div>
      <table style="border-collapse:collapse"><tbody>${rows}</tbody>
        <tr id="splitStatusRow"><td colspan="2" style="padding:6px 8px">${statusHtml}</td></tr>
      </table>
    </div>`;
}

function onSplitInput(input, pkey) {
  divideSplitValues[pkey] = parseFloat(input.value) || 0;
  // Only update the status row â€” don't re-render inputs (would kill focus)
  const statusRow = document.getElementById('splitStatusRow');
  if (!statusRow) return;
  const amt = parseFloat(document.getElementById('dAmount')?.value || 0);
  const people = _selectedPeople();
  const { valid, error } = computeShares(amt, divideSplitMode, people, divideSplitValues);

  // Compute remaining balance for this person (sum of others vs target)
  let balanceHtml = '';
  if (!valid && divideSplitMode !== 'equal' && divideSplitMode !== 'parts') {
    const othersSum = people.filter(p => p.key !== pkey).reduce((s, p) => s + (parseFloat(divideSplitValues[p.key]) || 0), 0);
    const target = divideSplitMode === 'percent' ? 100 : divideSplitMode === 'fraction' ? 1 : amt;
    const remaining = Math.round((target - othersSum) * 10000) / 10000;
    if (remaining > 0) {
      const label = divideSplitMode === 'percent' ? `${remaining}%` : divideSplitMode === 'fraction' ? remaining : fmtCur(remaining);
      balanceHtml = ` &nbsp;<button style="font-size:11px;padding:2px 8px;border:1px solid var(--br);border-radius:4px;background:var(--bg2);cursor:pointer;color:var(--t1)" onclick="setRemaining('${pkey}',${remaining})">Set balance: ${label}</button>`;
    }
  }

  statusRow.querySelector('td').innerHTML = valid
    ? `<span style="color:var(--green);font-weight:600">&#10003; Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>${balanceHtml}`;
}

function setRemaining(pkey, remaining) {
  divideSplitValues[pkey] = remaining;
  const input = document.querySelector(`#divSplitInputs input[data-pkey="${pkey}"]`);
  if (input) input.value = remaining;
  // Re-validate
  const statusRow = document.getElementById('splitStatusRow');
  if (!statusRow) return;
  const amt = parseFloat(document.getElementById('dAmount')?.value || 0);
  const people = _selectedPeople();
  const { valid, error } = computeShares(amt, divideSplitMode, people, divideSplitValues);
  statusRow.querySelector('td').innerHTML = valid
    ? `<span style="color:var(--green);font-weight:600">&#10003; Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>`;
}

async function addDivItem() {
  const details = document.getElementById('dDetails').value.trim();
  const amt = parseFloat(document.getElementById('dAmount').value);
  const date = document.getElementById('dDate').value || todayStr();
  if (!details) { toast('Enter details', 'warning'); return; }
  if (!amt || amt <= 0) { toast('Enter a valid amount', 'warning'); return; }
  if (divideSelected.size === 0) { toast('Select at least one person to divide with', 'warning'); return; }

  const people = _selectedPeople();
  const { valid, error, shares } = computeShares(amt, divideSplitMode, people, divideSplitValues);
  if (!valid) { toast(error || 'Invalid split', 'warning'); return; }

  const friends = _divFriends;
  const selfIncluded = divideSelected.has('self');
  const paidByName = dividePaidBy === 'self' ? 'You' : friends.find(f => f.id == dividePaidBy)?.name || 'Friend';
  const friendIds = [...divideSelected].filter(id => id !== 'self');
  const divideNames = people.map(p => p.name);
  const avgShare = Math.round((amt / people.length) * 100) / 100;

  // Capture CC info if paid by self and CC checkbox is checked
  let ccInfo = null;
  if (dividePaidBy === 'self' && document.getElementById('divCcCheck')?.checked) {
    const cardId = parseInt(document.getElementById('divCcCard')?.value);
    const discPct = parseFloat(document.getElementById('divCcDisc')?.value) || 0;
    const card = _ccCards.find(c => c.id === cardId);
    if (card) ccInfo = { cardId, discountPct: discPct, cardName: card.card_name };
  }

  const item = {
    date, details, amount: amt,
    perPerson: avgShare,
    divideAmong: people.length,
    paidByName, paidById: dividePaidBy,
    friendIds, selfIncluded,
    friendNames: divideNames,
    splitMode: divideSplitMode,
    personShares: shares,
    ccInfo,
  };

  if (_divEditIdx !== null) {
    divideItems[_divEditIdx] = item;
    _divEditIdx = null;
  } else {
    divideItems.push(item);
  }
  _saveDivideDraftItems();

  divideSelected = new Set();
  dividePaidBy = 'self';
  divideSplitMode = 'equal';
  divideSplitValues = {};
  renderDivide();
}

function editDivItem(i) {
  const item = divideItems[i];
  _divEditIdx = i;
  divideSelected = new Set(
    item.personShares?.length
      ? item.personShares.map(ps => String(ps.key))
      : [
          ...((item.friendIds || []).map(id => String(id))),
          ...(item.selfIncluded ? ['self'] : []),
        ]
  );
  dividePaidBy = String(item.paidById);
  divideSplitMode = item.splitMode || 'equal';
  divideSplitValues = _restoreSplitValues(divideSplitMode, item.personShares || [], parseFloat(item.amount) || 0);
  renderDivide();
  // Scroll to top of form
  document.getElementById('main').scrollTop = 0;
}

function removeDivItem(i) {
  divideItems.splice(i, 1);
  _saveDivideDraftItems();
  if (_divEditIdx === i) { _divEditIdx = null; divideSelected = new Set(); dividePaidBy = 'self'; }
  else if (_divEditIdx > i) _divEditIdx--;
  renderDivide();
}

async function clearDivForm() {
  if (!await confirmDialog('Clear all items?')) return;
  divideItems = [];
  _saveDivideDraftItems();
  divideSelected = new Set();
  dividePaidBy = 'self';
  divideSplitMode = 'equal';
  divideSplitValues = {};
  _divEditIdx = null;
  renderDivide();
}

function showSaveDivideModal() {
  if (divideItems.length === 0) return;
  const firstDate = divideItems[0]?.date || todayStr();
  const ccLinked = divideItems.filter(i => i.ccInfo).length;
  const ccNote = ccLinked > 0
    ? `<div style="background:var(--blue-l);color:var(--blue);border-radius:8px;padding:8px 12px;font-size:12px;margin-bottom:12px">CC ${ccLinked} item${ccLinked>1?'s':''} will be charged to credit card</div>`
    : '';
  openModal('Save Split - Enter Heading', `
    <div style="font-size:13px;color:var(--t2);margin-bottom:14px">
      This heading will be used for all saved records - your expense entry and each friend's transaction.
    </div>
    <div class="fg">
      <label class="fl full">Heading / Description *
        <input class="fi" id="divHeading" placeholder="e.g. Trip to Goa, Office Lunch..." autofocus>
      </label>
      <label class="fl">Date
        <input class="fi" type="date" id="divSaveDate" value="${firstDate}">
      </label>
      <label class="fl">My Expense Category${expenseCategoryDatalistHtml('')}</label>
    </div>
    <div style="margin:14px 0 12px">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:8px">MY EXPENSE TYPE</div>
      <div style="display:flex;gap:8px">
        <button id="divTypeFair" class="chip active" onclick="document.getElementById('divTypeFair').classList.add('active');document.getElementById('divTypeExtra').classList.remove('active')">Fair / Regular</button>
        <button id="divTypeExtra" class="chip" onclick="document.getElementById('divTypeExtra').classList.add('active');document.getElementById('divTypeFair').classList.remove('active')">Extra / Non-essential</button>
      </div>
    </div>
    ${ccNote}
    <div class="fa">
      <button class="btn btn-p" onclick="doSaveDivide()">Save All</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

async function doSaveDivide() {
  const heading = document.getElementById('divHeading').value.trim();
  const date = document.getElementById('divSaveDate').value || todayStr();
  if (!heading) { toast('Please enter a heading', 'warning'); return; }

  const friends = _divFriends;

  // â”€â”€ 1. Recompute summary (peopleMap) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const peopleMap = {};
  divideItems.forEach(item => {
    if (item.personShares && item.personShares.length > 0) {
      item.personShares.forEach(ps => {
        if (!peopleMap[ps.key]) peopleMap[ps.key] = { name: ps.name, totalShare: 0, totalGave: 0 };
        peopleMap[ps.key].totalShare += ps.share;
      });
    } else {
      item.friendIds.forEach(fid => {
        if (!peopleMap[fid]) {
          const fn = friends.find(f => f.id == fid);
          peopleMap[fid] = { name: fn?.name || '?', totalShare: 0, totalGave: 0 };
        }
        peopleMap[fid].totalShare += item.perPerson;
      });
      if (item.selfIncluded) {
        if (!peopleMap['self']) peopleMap['self'] = { name: 'You', totalShare: 0, totalGave: 0 };
        peopleMap['self'].totalShare += item.perPerson;
      }
    }
    const payerKey = item.paidById;
    if (payerKey !== undefined && payerKey !== null) {
      if (!peopleMap[payerKey]) {
        const fn = payerKey === 'self' ? { name: 'You' } : friends.find(f => f.id == payerKey);
        peopleMap[payerKey] = { name: fn?.name || '?', totalShare: 0, totalGave: 0 };
      }
      peopleMap[payerKey].totalGave += item.amount;
    }
  });

  // â”€â”€ 2. Save divide groups (split records) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const sessionId = String(Date.now());
  const participantFriendIds = [...new Set(divideItems.flatMap((item) => (item.personShares || []).map((ps) => Number(ps.key)).filter((key) => Number.isFinite(key) && key > 0)))];
  for (const item of divideItems) {
    const splits = item.personShares
      ? item.personShares.filter(ps => ps.key !== 'self').map(ps => ({ friend_id: ps.key, friend_name: ps.name, share_amount: ps.share }))
      : item.friendIds.map(fid => {
          const f = friends.find(x => x.id == fid);
          return { friend_id: fid, friend_name: f?.name || '?', share_amount: item.perPerson };
        });
    await api('/api/divide', { method: 'POST', body: {
      divide_date: item.date, details: item.details,
      paid_by: item.paidByName, total_amount: item.amount, splits,
      heading, session_id: sessionId,
    }});
    // Save CC transaction if paid by self and card was linked
    if (item.paidById === 'self' && item.ccInfo?.cardId) {
      await api('/api/cc/txns', { method: 'POST', body: {
        card_id: item.ccInfo.cardId,
        txn_date: item.date,
        description: item.details,
        amount: item.amount,
        discount_pct: item.ccInfo.discountPct || 0,
        source: 'split',
      }});
    }
  }

  // â”€â”€ 3. Save my expense entry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const isExtra = document.getElementById('divTypeExtra')?.classList.contains('active') || false;
  const expenseCategory = document.getElementById('eCategory')?.value.trim() || null;
  const selfEntry = peopleMap['self'];
  if (selfEntry && selfEntry.totalShare > 0) {
    const expR = await api('/api/expenses', { method: 'POST', body: {
      item_name: heading,
      category: expenseCategory,
      amount: Math.round(selfEntry.totalShare * 100) / 100,
      purchase_date: date,
      is_extra: isExtra,
    }});
    void expR; // CC transactions for split items were already saved per-item above
  }

  // â”€â”€ 4. Save friend loan transactions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  for (const [fid, p] of Object.entries(peopleMap)) {
    if (fid === 'self') continue;
    await api('/api/loans', { method: 'POST', body: {
      friend_id: parseInt(fid),
      txn_date: date,
      details: heading,
      paid: Math.round(p.totalShare * 100) / 100,
      received: Math.round((p.totalGave || 0) * 100) / 100,
    }});
  }

  closeModal();
  divideItems = [];
  divideSelected = new Set();
  dividePaidBy = 'self';
  divideSplitMode = 'equal';
  divideSplitValues = {};
  _divEditIdx = null;
  _saveDivideDraftItems();
  _divExpandedId = null;
  // Reload groups from DB then re-render
  const dData = await api('/api/divide');
  _divGroups = dData?.groups || [];
  renderDivide();
  const shareableFriendIds = participantFriendIds.filter((friendId) => {
    const friend = _divFriends.find((entry) => Number(entry.id) === Number(friendId));
    return !!friend?.linked_user_id;
  });
  if (shareableFriendIds.length > 0) {
    const shouldShare = await confirmDialog(`Share this saved split history with ${shareableFriendIds.length} linked friend${shareableFriendIds.length !== 1 ? 's' : ''} now? They will be able to view the details in their profile.`);
    if (shouldShare) {
      const shareRes = await api('/api/divide/share-session', { method: 'POST', body: { session_key: sessionId, friend_ids: shareableFriendIds } });
      if (shareRes?.success) {
        const refreshed = await api('/api/divide');
        _divGroups = refreshed?.groups || [];
        renderDivide();
        toast('Saved and shared with linked friends', 'success', 4500);
        return;
      }
      toast(shareRes?.error || 'Saved, but sharing failed. You can share it later from Saved Splits History.', 'warning', 4500);
      return;
    }
  }
  const friendCount = Object.keys(peopleMap).filter(k => k !== 'self').length;
  toast(`Saved!${selfEntry?.totalShare > 0 ? ' Expense added to your account.' : ''} ${friendCount} friend transaction(s) recorded.`, 'success', 4500);
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// REPORTS â€” Year / Month / Expense drill-down
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// Reports now live in reports-ui.js (window.loadReports), loaded before this file.

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// EMI CALCULATOR
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function loadEMI() {
  const ccData = await api('/api/cc/cards');
  renderEmiCalculatorPage(ccData?.cards || []);
}

function emiSetCard(cardId) {
  const value = cardId === '' ? '' : String(cardId);
  const input = document.getElementById('emiCcId');
  if (input) input.value = value;
  document.querySelectorAll('[id^="emiCcChip_"]').forEach(el => el.classList.remove('active'));
  const targetId = value ? `emiCcChip_${value}` : 'emiCcChip_none';
  document.getElementById(targetId)?.classList.add('active');
  _emiGstToggle();
}

function _emiGstToggle() {
  const gst = document.getElementById('emiGST')?.checked;
  const cc  = document.getElementById('emiCcId')?.value;
  const gstWrap = document.getElementById('emiGstOffsetWrap');
  const chargesRow = document.getElementById('emiCcChargesRow');
  if (gstWrap) gstWrap.style.display = (gst && cc) ? '' : 'none';
  if (chargesRow) chargesRow.style.display = cc ? '' : 'none';
}

function _emiCalcProcGst() {
  const charges = parseFloat(document.getElementById('emiCcCharges')?.value) || 0;
  const gstPct  = parseFloat(document.getElementById('emiCcChargesGst')?.value) || 0;
  const gstAmt  = Math.round(charges * gstPct / 100 * 100) / 100;
  const el = document.getElementById('emiCcChargesGstAmt');
  if (el) el.value = (charges > 0 && gstPct > 0) ? `Rs ${gstAmt.toFixed(2)}` : '-';
}

function calcEMI(silent = false) {
  const loanAmt = parseFloat(document.getElementById('emiP').value);
  const R = parseFloat(document.getElementById('emiR').value);
  const N = Number(document.getElementById('emiN').value);
  const gst = document.getElementById('emiGST').checked;
  const charges = parseFloat(document.getElementById('emiCharges').value) || 0;
  const chargesInc = document.getElementById('emiChargesInc').checked;
  if (!Number.isFinite(loanAmt) || !Number.isFinite(R) || !Number.isInteger(N) || loanAmt<=0 || R<0 || N<=0 || N>600 || charges<0) {
    window._emiCalcResult = null;
    window._emiCalcSchedule = [];
    renderEmiCalculation();
    if (!silent) toast('Enter a positive loan amount, a valid rate and 1 to 600 months', 'warning');
    return;
  }

  // Principal for EMI calculation: include charges if financed
  const P = chargesInc ? loanAmt + charges : loanAmt;

  const r = R/12/100;
  let emi = r===0 ? P/N : (P*r*Math.pow(1+r,N))/(Math.pow(1+r,N)-1);
  emi = Math.round(emi*100)/100;

  let bal=P, totI=0, totG=0;
  const sched = [];
  for (let m=1; m<=N; m++) {
    const interest = Math.round(bal*r*100)/100;
    const princ = Math.round((emi-interest)*100)/100;
    const woGST = Math.round((interest+princ)*100)/100;
    const g = gst ? Math.round(interest*0.18*100)/100 : 0;
    const wGST = Math.round((woGST+g)*100)/100;
    bal = Math.max(0, Math.round((bal-princ)*100)/100);
    totI+=interest; totG+=g;
    sched.push({m,interest,princ,woGST,g,wGST,bal});
  }
  totI=Math.round(totI*100)/100; totG=Math.round(totG*100)/100;
  const totAmt=Math.round((P+totI)*100)/100;
  // If charges NOT included in principal, they are paid upfront â€” add to grand total
  const upfrontCharges = (!chargesInc && charges>0) ? charges : 0;
  const grand=Math.round((totAmt+totG+upfrontCharges)*100)/100;

  // Store computed values + full schedule for editing
  window._emiCalcResult = { P, loanAmt, charges, chargesInc, R, N, gst, emi, totI, totG, totAmt, grand };
  window._emiCalcSchedule = sched.map(s => ({ ...s })); // mutable copy

  renderEmiCalculation();
}

function buildCalcSummaryStats() {
  return emiCalculatorSummary();
}

function refreshCalcSummary() {
  const banner = document.getElementById('emiResultBanner');
  if (banner) banner.innerHTML = emiCalculatorSummary();
}

function renderCalcSchedRows() {
  return emiCalculatorScheduleRows();
}

function refreshCalcSchedTable() {
  const tbody = document.querySelector('#calcSchedTable tbody');
  if (tbody) tbody.innerHTML = renderCalcSchedRows();
  emiCalculatorScheduleFooter();
}

function showCalcRowEdit(idx) {
  const row = window._emiCalcSchedule[idx];
  if (!row) return;
  const currentEmi = row.woGST || (row.interest + row.princ);
  showModal(
    '<div class="modal-title">Edit Month ' + row.m + '</div>' +
    '<label class="fl" style="flex-direction:row;align-items:center;gap:8px;margin-bottom:14px">' +
    '<input type="checkbox" id="calcAutoEmi" checked style="width:auto;margin:0" onchange="calcRowToggleMode()"> Auto-calculate EMI from Interest + Principal</label>' +
    '<div class="fg">' +
    '<label class="fl">Interest (&#8377;)<input class="fi" type="number" id="calcRowInterest" value="' + row.interest.toFixed(2) + '" step="0.01" oninput="calcRowLive()"></label>' +
    '<label class="fl">Principal (&#8377;)<input class="fi" type="number" id="calcRowPrinc" value="' + row.princ.toFixed(2) + '" step="0.01" oninput="calcRowLive()"></label>' +
    '</div>' +
    '<label class="fl" style="margin-top:8px">EMI Amount (&#8377;)<input class="fi" type="number" id="calcRowEmi" value="' + currentEmi.toFixed(2) + '" step="0.01" oninput="calcRowEmiLive()" readonly style="background:var(--bg);color:var(--t3)"></label>' +
    '<div id="calcRowPreview" style="background:var(--bg);border-radius:8px;padding:10px 14px;font-size:13px;color:var(--t2);margin-top:4px"></div>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="applyCalcRowEdit(' + idx + ')">Apply</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>'
  );
}

function calcRowToggleMode() {
  const auto = document.getElementById('calcAutoEmi').checked;
  const emiEl = document.getElementById('calcRowEmi');
  const intEl = document.getElementById('calcRowInterest');
  const prEl = document.getElementById('calcRowPrinc');
  if (auto) {
    emiEl.readOnly = true; emiEl.style.background = 'var(--bg)'; emiEl.style.color = 'var(--t3)';
    intEl.readOnly = false; intEl.style.background = ''; intEl.style.color = '';
    prEl.readOnly = false; prEl.style.background = ''; prEl.style.color = '';
    calcRowLive();
  } else {
    emiEl.readOnly = false; emiEl.style.background = ''; emiEl.style.color = '';
    intEl.readOnly = true; intEl.style.background = 'var(--bg)'; intEl.style.color = 'var(--t3)';
    prEl.readOnly = true; prEl.style.background = 'var(--bg)'; prEl.style.color = 'var(--t3)';
    calcRowEmiLive();
  }
}

function calcRowLive() {
  const i = parseFloat(document.getElementById('calcRowInterest').value) || 0;
  const p = parseFloat(document.getElementById('calcRowPrinc').value) || 0;
  const emi = Math.round((i + p) * 100) / 100;
  document.getElementById('calcRowEmi').value = emi.toFixed(2);
  document.getElementById('calcRowPreview').innerHTML = 'EMI = ' + i.toFixed(2) + ' + ' + p.toFixed(2) + ' = <strong>' + emi.toFixed(2) + '</strong>';
}

function calcRowEmiLive() {
  const i = parseFloat(document.getElementById('calcRowInterest').value) || 0;
  const emi = parseFloat(document.getElementById('calcRowEmi').value) || 0;
  const p = Math.round((emi - i) * 100) / 100;
  const el = document.getElementById('calcRowPreview');
  el.innerHTML = 'Principal = <strong>' + p.toFixed(2) + '</strong>' +
    (p < 0 ? ' <span style="color:var(--red)">(EMI less than interest)</span>' : '');
}

function applyCalcRowEdit(idx) {
  const row = window._emiCalcSchedule[idx];
  const auto = document.getElementById('calcAutoEmi').checked;
  const newInterest = parseFloat(document.getElementById('calcRowInterest').value) || 0;
  const newEmi = parseFloat(document.getElementById('calcRowEmi').value);
  if (!newEmi || newEmi <= 0) { toast('Enter a valid amount', 'warning'); return; }
  let newPrinc;
  if (auto) {
    newPrinc = parseFloat(document.getElementById('calcRowPrinc').value) || 0;
  } else {
    newPrinc = Math.round((newEmi - newInterest) * 100) / 100;
    if (newPrinc < 0) { toast('EMI cannot be less than interest (' + newInterest.toFixed(2) + ')', 'error'); return; }
  }
  row.interest = newInterest;
  row.princ = newPrinc;
  row.woGST = newEmi;
  const g = window._emiCalcResult?.gst ? Math.round(newInterest * 0.18 * 100) / 100 : 0;
  row.g = g;
  row.wGST = Math.round((newEmi + g) * 100) / 100;
  row._edited = true;
  closeModal();
  refreshCalcSchedTable();
  refreshCalcSummary();
  toast('Month ' + row.m + ' updated', 'success');
}

function showCalcBulkEdit() {
  const c = window._emiCalcResult;
  if (!c) return;
  showModal(
    '<div class="modal-title">Bulk Edit EMI Amount</div>' +
    '<p style="color:var(--t2);font-size:13px;margin-bottom:4px">Set one EMI amount for <strong>all months</strong>. Interest stays fixed per row; principal is recalculated for each.</p>' +
    '<label class="fl" style="margin-top:12px">New EMI Amount (&#8377;)<input class="fi" type="number" id="calcBulkEmi" value="' + c.emi.toFixed(2) + '" step="0.01"></label>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="applyCalcBulkEdit()">Apply to All</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>'
  );
}

function applyCalcBulkEdit() {
  const newEmi = parseFloat(document.getElementById('calcBulkEmi').value);
  if (!newEmi || newEmi <= 0) { toast('Enter a valid amount', 'warning'); return; }
  const gstOn = window._emiCalcResult?.gst;
  let anyNeg = false;
  window._emiCalcSchedule.forEach(row => {
    const newPrinc = Math.round((newEmi - row.interest) * 100) / 100;
    if (newPrinc < 0) { anyNeg = true; return; }
    row.princ = newPrinc;
    row.woGST = newEmi;
    const g = gstOn ? Math.round(row.interest * 0.18 * 100) / 100 : 0;
    row.g = g;
    row.wGST = Math.round((newEmi + g) * 100) / 100;
    row._edited = true;
  });
  closeModal();
  refreshCalcSchedTable();
  refreshCalcSummary();
  if (anyNeg) toast('Some months have interest > new EMI - those rows were skipped', 'warning');
  else toast('All months updated to ' + fmtCur(newEmi), 'success');
}

async function saveEmiCalc(andActivate) {
  const c = window._emiCalcResult;
  if (!c) { toast('Calculate first', 'warning'); return; }
  const name = document.getElementById('emiName').value.trim();
  if (!name) { toast('Enter a loan name to save', 'warning'); document.getElementById('emiName').focus(); return; }
  const description = document.getElementById('emiDesc').value.trim();
  const tag = document.getElementById('emiTag').value.trim();

  const ccId = document.getElementById('emiCcId')?.value;
  const gstOffset = document.getElementById('emiGstOffset')?.value;
  const ccCharges    = parseFloat(document.getElementById('emiCcCharges')?.value) || 0;
  const ccChargesGst = parseFloat(document.getElementById('emiCcChargesGst')?.value) || 0;
  const plannerAdvanceMonth = document.getElementById('emiPlannerAdvance')?.checked;
  const body = {
    name, description, tag,
    principal: c.P, annual_rate: c.R, tenure_months: c.N,
    monthly_emi: c.emi, total_interest: c.totI,
    gst_rate: c.gst ? 18 : 0, total_gst: c.totG,
    total_amount: c.totAmt, grand_total: c.grand,
    planner_advance_month: plannerAdvanceMonth ? 1 : 0,
    upfront_charge: c.chargesInc ? 0 : c.charges,
    credit_card_id: ccId ? parseInt(ccId) : null,
    gst_month_offset: (ccId && c.gst && gstOffset) ? parseInt(gstOffset) : 0,
    cc_processing_charge: ccId && ccCharges > 0 ? ccCharges : null,
    cc_processing_gst_pct: ccId && ccCharges > 0 && ccChargesGst > 0 ? ccChargesGst : null,
    // Store loan breakdown in description if not already set
    ...(c.charges > 0 && !description ? {
      description: `Loan: ${fmtCur(c.loanAmt)}, Charges: ${fmtCur(c.charges)} (${c.chargesInc ? 'financed' : 'upfront'})`
    } : {})
  };
  const r = await api('/api/emi/records', { method: 'POST', body });
  if (!r?.id) { toast(r?.error || 'Save failed', 'error'); return; }

  if (andActivate) {
    if (!_expenseCategories.length) await loadExpenseCategories();
    showModal(`<div class="modal-title">Activate EMI</div>
      <p style="color:var(--t2);font-size:14px;margin-bottom:16px">Choose the EMI start date. Installment schedule will be generated from this date.</p>
      <label class="fl">Start Date<input class="fi" type="date" id="emiStartDate" value="${todayStr()}"></label>
      <label class="fl" style="flex-direction:row;align-items:center;gap:8px;margin-top:12px">
        <input type="checkbox" id="emiAddExpenses" checked style="width:auto;margin:0" onchange="_emiExpTypeToggle()"> Add installments to Expenses</label>
      <div id="emiExpTypeWrap" style="margin-top:10px">
        <label class="fl">Expense Type
          <select class="fi" id="emiExpType">
            <option value="0">Fair (Essential)</option>
            <option value="1">Extra (Discretionary)</option>
          </select>
        </label>
        <label class="fl">Expense Category${expenseCategoryDatalistHtml('')}</label>
      </div>
      <div style="display:flex;gap:8px;margin-top:16px">
        <button class="btn btn-p" onclick="doActivateEmi(${r.id})">Activate</button>
        <button class="btn btn-g" onclick="closeModal()">Later</button>
      </div>`);
  } else {
    toast('EMI saved! Go to My EMIs to manage it.', 'success');
  }
}

async function doActivateEmi(id) {
  const start_date = document.getElementById('emiStartDate').value;
  if (!start_date) { toast('Pick a start date', 'warning'); return; }
  const add_expenses = document.getElementById('emiAddExpenses').checked;
  const expense_type = add_expenses ? parseInt(document.getElementById('emiExpType').value) : 0;
  const expense_category = add_expenses ? (document.getElementById('eCategory')?.value.trim() || null) : null;

  // Use custom schedule if any rows were edited in the calculator
  const sched = window._emiCalcSchedule;
  const hasEdits = sched && sched.some(r => r._edited);
  let res;
  if (hasEdits) {
    const schedule = sched.map(r => ({
      installment_no: r.m,
      principal_component: r.princ,
      interest_component: r.interest,
      gst_amount: r.g || 0,
      emi_amount: r.woGST || (r.princ + r.interest)
    }));
    res = await api(`/api/emi/records/${id}/activate-with-schedule`, { method: 'POST', body: { start_date, schedule, add_expenses, expense_type, expense_category } });
  } else {
    res = await api(`/api/emi/records/${id}/activate`, { method: 'POST', body: { start_date, add_expenses, expense_type, expense_category } });
  }

  if (res?.success) {
    closeModal();
    toast('EMI activated! Installments created.', 'success');
    setTimeout(() => switchTab('emitracker'), 800);
  } else toast(res?.error || 'Activation failed', 'error');
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// DASHBOARD
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// Dashboard page: public/js/dashboard-ui.js (loadDashboard).


// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// TRIPS
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
let _trips = [];
let _selectedTripId = null;
let _tripDetail = null;
let tripsFilter = 'all';   // all | active | completed | i_owe | they_owe
let tripsPage = 1;
const TRIPS_PAGE_SIZE = 10;

// â”€â”€ Trip expense form state â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
let _tripExpSel = new Set();    // member_key set
let _tripExpPaidBy = 'self';
let _tripExpMode = 'equal';
let _tripExpIsSettlement = false;
let _tripExpValues = {};
let _tripExpEditId = null;
let _tripEditCcTxnId = null;
let _tripEditCcLink = null;
let _tripFinalizePreview = [];
let _tripFinalizeLiveFriends = [];
let _tripBulkSel = new Set();
let _tripBulkMode = 'equal';
let _tripBulkValues = {};
let _tripCurrencies = null;
let _tripItineraryCollapsed = false;
let _adminCurrencies = [];
const ADMIN_CURRENCY_COUNTRY_LABELS = {
  AED: 'United Arab Emirates',
  AUD: 'Australia',
  BGN: 'Bulgaria',
  BRL: 'Brazil',
  CAD: 'Canada',
  CHF: 'Switzerland',
  CNY: 'China',
  CZK: 'Czech Republic',
  DKK: 'Denmark',
  EUR: 'Eurozone',
  GBP: 'United Kingdom',
  HKD: 'Hong Kong',
  HUF: 'Hungary',
  IDR: 'Indonesia',
  ILS: 'Israel',
  INR: 'India',
  ISK: 'Iceland',
  JPY: 'Japan',
  KRW: 'South Korea',
  MXN: 'Mexico',
  MYR: 'Malaysia',
  NOK: 'Norway',
  NZD: 'New Zealand',
  PHP: 'Philippines',
  PLN: 'Poland',
  RON: 'Romania',
  SEK: 'Sweden',
  SGD: 'Singapore',
  THB: 'Thailand',
  TRY: 'Turkey',
  USD: 'United States',
  VND: 'Vietnam',
  ZAR: 'South Africa',
};
const TRIP_BULK_SPLIT_MODES = SPLIT_MODES.filter((mode) => mode.key !== 'amount');

function getAdminCurrencyLabel(currencyCode = '') {
  const code = String(currencyCode || '').trim().toUpperCase();
  if (!code) return '';
  const countryLabel = ADMIN_CURRENCY_COUNTRY_LABELS[code];
  return countryLabel ? `${code} (${countryLabel})` : code;
}

function getTripItineraryItemById(itemId) {
  if (!_tripDetail?.itinerary_items?.length || itemId == null) return null;
  return _tripDetail.itinerary_items.find((item) => String(item.id) === String(itemId)) || null;
}

function _findTripExpenseById(expenseId) {
  if (!_tripDetail?.expenses?.length || expenseId == null) return null;
  return _tripDetail.expenses.find((expense) => String(expense.id) === String(expenseId)) || null;
}

function isTripSettlementExpense(expense) {
  return String(expense?.split_mode || '').trim().toLowerCase() === 'settlement';
}

function shouldShowTripSharedDetails(expense) {
  const splits = Array.isArray(expense?.splits) ? expense.splits : [];
  if (splits.length > 1) return true;
  if (splits.length !== 1) return false;
  const split = splits[0] || {};
  const splitKey = String(split?.member_key || '').trim();
  const paidByKey = String(expense?.paid_by_key || '').trim();
  if (splitKey && paidByKey && splitKey !== paidByKey) return true;
  const nameKey = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return nameKey(split?.member_name) !== nameKey(expense?.paid_by_name);
}

function buildTripMemberShareTotals(trip) {
  const members = Array.isArray(trip?.members) ? trip.members : [];
  const spendingExpenses = Array.isArray(trip?.expenses)
    ? trip.expenses.filter((expense) => !isTripSettlementExpense(expense))
    : [];
  const memberNameKey = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const memberShareKey = (member) => String(member?.id ?? _memberKey(member) ?? '');
  const memberByName = new Map();
  const peopleMap = {};

  members.forEach((member) => {
    const key = memberShareKey(member);
    memberByName.set(memberNameKey(member?.member_name), key);
    peopleMap[key] = {
      member_key: key,
      member_name: member?.member_name || 'Member',
      share_total: 0,
    };
  });

  spendingExpenses.forEach((expense) => {
    (expense.splits || []).forEach((split) => {
      const byNameKey = memberByName.get(memberNameKey(split?.member_name));
      const matchedMember = byNameKey
        ? members.find((member) => memberShareKey(member) === byNameKey)
        : members.find((member) => {
            const stableKey = memberShareKey(member);
            return String(split?.member_key || '') === stableKey || String(split?.member_key || '') === String(_memberKey(member));
          });
      const targetKey = byNameKey || (matchedMember ? memberShareKey(matchedMember) : String(split?.member_key || ''));
      if (peopleMap[targetKey]) peopleMap[targetKey].share_total += Number(split?.share_amount || 0);
    });
  });

  return members.map((member) => {
    const key = memberShareKey(member);
    const total = peopleMap[key]?.share_total || 0;
    return {
      member_key: key,
      member_name: member?.member_name || 'Member',
      share_total: Math.round(total * 100) / 100,
    };
  });
}

function tripExpenseSelectionLabel() {
  return _tripExpIsSettlement ? 'Choose who received this payment.' : 'Choose members who should share this expense.';
}

function tripRefreshSelectionChips() {
  const container = document.getElementById('tripDivChips');
  if (!container) return;
  container.querySelectorAll('.trip-only-member').forEach(button => {
    button.hidden = _tripExpIsSettlement;
  });
  container.querySelectorAll('.fr-chip').forEach((btn) => {
    const match = btn.getAttribute('onclick')?.match(/tripToggleMember\('(.+?)'\)/);
    if (!match) return;
    const chipKey = match[1];
    const selected = _tripExpSel.has(chipKey);
    btn.classList.toggle('sel', selected);
    const cbox = btn.querySelector('.cbox');
    if (cbox) {
      cbox.classList.toggle('chk', selected);
      cbox.innerHTML = selected ? '&#10003;' : '';
    }
  });
}

function tripExpenseSetEntryKind(kind) {
  _tripExpIsSettlement = kind === 'settlement';
  const saveButton = document.getElementById('tripExpenseSave');
  if (saveButton) saveButton.textContent = _tripExpIsSettlement ? 'Save payment' : 'Save expense';
  const expenseDetailsRow = document.getElementById('tripExpenseDetailsRow');
  if (expenseDetailsRow) expenseDetailsRow.style.display = _tripExpIsSettlement ? 'none' : '';
  const settlementDetailsRow = document.getElementById('tripSettlementDetailsRow');
  if (settlementDetailsRow) settlementDetailsRow.style.display = _tripExpIsSettlement ? '' : 'none';
  const entryButtons = document.querySelectorAll('.trip-entry-kind-chip');
  entryButtons.forEach((button) => {
    const buttonKind = button.getAttribute('data-entry-kind');
    button.classList.toggle('active', (_tripExpIsSettlement && buttonKind === 'settlement') || (!_tripExpIsSettlement && buttonKind === 'expense'));
  });
  const help = document.getElementById('tripExpenseShareHelp');
  if (help) {
    help.textContent = _tripExpIsSettlement
      ? 'Select exactly one receiving member. This records a member-to-member payment and updates balances without increasing the trip total.'
      : 'Tap Only beside a name to assign the full cost to that member. Paid By stays the same.';
  }
  const splitModes = document.getElementById('tripExpenseSplitModes');
  if (splitModes) splitModes.style.display = _tripExpIsSettlement ? 'none' : '';
  const splitModesLabel = document.getElementById('tripExpenseSplitModesLabel');
  if (splitModesLabel) splitModesLabel.style.display = _tripExpIsSettlement ? 'none' : '';
  const participantTitle = document.getElementById('tripExpenseParticipantTitle');
  if (participantTitle) participantTitle.textContent = _tripExpIsSettlement ? 'Select Receiver' : 'Share Expense With Members';
  const payeeHint = document.getElementById('tripExpensePayeeHint');
  if (payeeHint) payeeHint.style.display = _tripExpIsSettlement ? '' : 'none';
  if (_tripExpIsSettlement) {
    if (_tripExpSel.has(_tripExpPaidBy)) _tripExpSel.delete(_tripExpPaidBy);
    if (_tripExpSel.size > 1) _tripExpSel = new Set([[..._tripExpSel][0]]);
  }
  tripRefreshSelectionChips();
  tripExpenseToggleLedgerFields();
  tripUpdateSplitInputs();
}

async function loadTrips() {
  const data = await api('/api/trips');
  _trips = data?.trips || [];
  _selectedTripId = null;
  _tripDetail = null;
  _tripItineraryCollapsed = false;
  renderTripList();
}

let _tripsFiltered = [];
function renderTripList() {
  const allTrips = _trips;
  let filtered = allTrips;
  if (tripsFilter === 'active') filtered = allTrips.filter(t => t.status === 'active');
  else if (tripsFilter === 'completed') filtered = allTrips.filter(t => t.status === 'completed');
  else if (tripsFilter === 'i_owe') filtered = allTrips.filter(t => t.selfNet < -0.01);
  else if (tripsFilter === 'they_owe') filtered = allTrips.filter(t => t.selfNet > 0.01);
  else if (tripsFilter === 'pending') filtered = allTrips.filter(t => Math.abs(t.selfNet) > 0.01);
  else if (tripsFilter === 'settled') filtered = allTrips.filter(t => Math.abs(t.selfNet) <= 0.01);
  _tripsFiltered = filtered;

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / TRIPS_PAGE_SIZE));
  tripsPage = Math.min(tripsPage, totalPages);
  const start = (tripsPage - 1) * TRIPS_PAGE_SIZE;
  const page = filtered.slice(start, start + TRIPS_PAGE_SIZE);

  const filterChips = [
    ['all', 'All'], ['active', 'Active'], ['completed', 'Completed'],
    ['pending', 'Settlement Pending'], ['i_owe', 'I Owe'], ['they_owe', 'They Owe'], ['settled', 'Settled']
  ].map(([k, l]) => `<button class="chip ${tripsFilter === k ? 'active' : ''}" onclick="tripsFilter='${k}';tripsPage=1;renderTripList()">${l}</button>`).join('');

  const tripCards = page.map(t => {
    const statusBadge = t.status === 'completed'
      ? `<span style="font-size:10px;padding:2px 7px;background:var(--green-l);color:var(--green);border-radius:20px;font-weight:600">Completed</span>`
      : `<span style="font-size:10px;padding:2px 7px;background:var(--blue-l);color:var(--blue);border-radius:20px;font-weight:600">Active</span>`;
    const sharedBadge = !t.is_owner ? `<span style="font-size:10px;padding:2px 7px;background:#FFF3E0;color:#E65100;border-radius:20px;font-weight:600;margin-left:4px">Shared</span>` : '';
    const netColor = t.selfNet > 0.01 ? 'var(--green)' : t.selfNet < -0.01 ? 'var(--red)' : 'var(--t3)';
    const netLabel = t.selfNet > 0.01 ? `+${fmtCur(t.selfNet)} net` : t.selfNet < -0.01 ? `${fmtCur(Math.abs(t.selfNet))} owed` : 'Settled';
    const memberNames = t.members.map(m => m.member_name).join(', ');
    const dateStr = t.end_date ? `${fmtDate(t.start_date)} -> ${fmtDate(t.end_date)}` : `From ${fmtDate(t.start_date)}`;
    const countdownText = tripStartsInLabel(t.start_date);
    return `<div class="card" style="cursor:pointer;margin-bottom:10px" onclick="openTripDetail(${t.id})">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px">
        <div style="font-size:16px;font-weight:700">${t.name} ${statusBadge}${sharedBadge}</div>
        <div style="font-size:16px;font-weight:700;color:${netColor}">${netLabel}</div>
      </div>
      <div style="font-size:12px;color:var(--t2);margin-bottom:4px">${dateStr}${countdownText ? ` <span style="margin-left:8px;color:var(--green);font-weight:700">${escHtml(countdownText)}</span>` : ''}</div>
      <div style="font-size:12px;color:var(--t3)">
        <span style="margin-right:12px">${t.members.length} members: ${memberNames}</span>
        <span>${fmtCur(t.totalExpenses)} total &middot; ${t.expenseCount} expense${t.expenseCount !== 1 ? 's' : ''}</span>
      </div>
    </div>`;
  }).join('') || `<div style="color:var(--t3);text-align:center;padding:40px">No trips found.</div>`;

  // Pagination
  let pagHtml = '';
  if (totalPages > 1) {
    pagHtml = `<div class="pagination" style="margin-top:14px">
      <button class="pg-btn" ${tripsPage <= 1 ? 'disabled' : ''} onclick="tripsPage=${tripsPage - 1};renderTripList()">&larr; Prev</button>
      <div class="pg-info">
        <span class="pg-range">${start + 1}&ndash;${Math.min(start + TRIPS_PAGE_SIZE, total)} of ${total}</span>
        <div class="pg-pages">
          ${paginationPages(tripsPage, totalPages).map((page) => page === '...'
            ? `<span class="pg-ellipsis">...</span>`
            : `<button class="pg-num ${page === tripsPage ? 'active' : ''}" onclick="tripsPage=${page};renderTripList()">${page}</button>`
          ).join('')}
        </div>
      </div>
      <button class="pg-btn" ${tripsPage >= totalPages ? 'disabled' : ''} onclick="tripsPage=${tripsPage + 1};renderTripList()">Next &rarr;</button>
    </div>`;
  }

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
        <div style="font-size:20px;font-weight:700">Trips</div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-s btn-sm" onclick="downloadTripsPdf(_tripsFiltered)">PDF</button>
          <button class="btn btn-p btn-sm" onclick="showCreateTripModal()">+ New Trip</button>
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px">${filterChips}</div>
      ${tripCards}
      ${pagHtml}
    </div>`;
}

async function openTripDetail(tripId) {
  _selectedTripId = tripId;
  const data = await api(`/api/trips/${tripId}`);
  if (!data?.trip) { toast('Trip not found', 'error'); return; }
  _tripDetail = data.trip;
  _tripExpSel = new Set(_tripDetail.members.map(m => _memberKey(m)));
  // For linked (non-owner) members, default paid-by to their own member key
  const _myMem = !data.trip.isOwner ? data.trip.members.find(m => m.linked_user_id === _currentUserId) : null;
  _tripExpPaidBy = _myMem ? _memberKey(_myMem) : 'self';
  _tripExpIsSettlement = false;
  _tripExpMode = 'equal';
  _tripExpValues = {};
  _tripExpEditId = null;
  renderTripDetail();
}

async function renderTripDetail() {
  await getCcCardsForForm();
  const trip = _tripDetail;
  if (!trip) return;

  // â”€â”€ Build member keyâ†’name map â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const memberMap = {};
  trip.members.forEach(m => {
    const key = _memberKey(m);
    memberMap[key] = { name: m.member_name, id: m.id, locked: m.is_locked };
  });
  // Determine current user's member key (for linked members)
  const myLinkedMember = !trip.isOwner ? trip.members.find(m => m.linked_user_id === _currentUserId) : null;
  const myMemberKey = trip.isOwner ? 'self' : (myLinkedMember ? _memberKey(myLinkedMember) : 'self');
  const canEdit = trip.isOwner || trip.userPermission !== 'view';
  const canMutateExpenses = canEdit && canEditTripExpensesByStatus(trip.status);

  // â”€â”€ Paid-by chips â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const paidByChips = trip.members.map(m => {
    const key = _memberKey(m);
    return `<button class="chip ${_tripExpPaidBy === key ? 'active' : ''}" onclick="tripSetPaidBy('${key}')">${m.member_name}</button>`;
  }).join('');

  // â”€â”€ Divide-between chips â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const divChips = trip.members.map(m => {
    const key = _memberKey(m);
    const sel = _tripExpSel.has(key);
    return `<button class="fr-chip ${sel ? 'sel' : ''}" onclick="tripToggleMember('${key}')">
      <span class="cbox ${sel ? 'chk' : ''}">${sel ? '&#10003;' : ''}</span>${m.member_name}
    </button>`;
  }).join('');

  // â”€â”€ Split mode chips â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const splitChips = SPLIT_MODES.map(m =>
    `<button class="chip split-mode-chip ${_tripExpMode === m.key ? 'active' : ''}" data-mode="${m.key}" onclick="tripSetSplitMode('${m.key}')">${m.label}</button>`
  ).join('');

  // â”€â”€ Expenses table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let expensesHtml = '';
  if (trip.expenses.length > 0) {
    const rows = trip.expenses.map(e => {
      const editing = _tripExpEditId != null && String(_tripExpEditId) === String(e.id);
      const splitSummary = e.splits.map(s => `${s.member_name}: ${fmtCur(s.share_amount)}`).join(', ');
      return `<tr style="${editing ? 'background:var(--blue-l)' : ''}">
        <td>${fmtDate(e.expense_date)}</td>
        <td>${e.details}</td>
        <td style="font-weight:600">${e.paid_by_name}</td>
        <td class="td-m">${fmtCur(e.amount)}<span style="font-size:10px;color:var(--t3);margin-left:4px">${e.split_mode !== 'equal' ? '(' + e.split_mode + ')' : ''}</span></td>
        <td style="font-size:11px;color:var(--t2)">${splitSummary}</td>
        <td>
          ${canMutateExpenses ? `<button class="btn-d" style="color:var(--em)" onclick="tripEditExpense(${e.id})">Edit</button>
          <button class="btn-d" onclick="tripDeleteExpense(${e.id})">Del</button>` : ''}
        </td>
      </tr>`;
    }).join('');
    expensesHtml = `<div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Details</th><th>Paid By</th><th class="td-m">Amount</th><th>Split</th><th style="width:90px">Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  } else {
    expensesHtml = `<div style="color:var(--t3);text-align:center;padding:20px">No expenses yet.</div>`;
  }

  // â”€â”€ Settlement summary â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const peopleMap = {};
  trip.members.forEach(m => {
    const key = _memberKey(m);
    peopleMap[key] = { name: m.member_name, totalShare: 0, totalGave: 0 };
  });
  trip.expenses.forEach(e => {
    e.splits.forEach(s => { if (peopleMap[s.member_key]) peopleMap[s.member_key].totalShare += s.share_amount; });
    if (peopleMap[e.paid_by_key]) peopleMap[e.paid_by_key].totalGave += e.amount;
  });
  const settleRows = Object.entries(peopleMap).sort(([a],[b]) => a === myMemberKey ? -1 : b === myMemberKey ? 1 : 0).map(([key, p]) => {
    const isSelf = key === myMemberKey;
    const net = p.totalGave - p.totalShare;
    const netColor = net > 0.005 ? 'var(--green)' : net < -0.005 ? 'var(--red)' : 'var(--t3)';
    const netLabel = net > 0.005 ? `+${fmtCur(net)} (overpaid)` : net < -0.005 ? `${fmtCur(Math.abs(net))} owed` : 'Settled';
    return `<tr style="${isSelf ? 'background:var(--blue-l);font-style:italic' : ''}">
      <td style="font-weight:600">${p.name}${isSelf ? ' (me)' : ''}</td>
      <td class="td-m">${fmtCur(p.totalShare)}</td>
      <td class="td-m" style="color:var(--green)">${p.totalGave > 0 ? fmtCur(p.totalGave) : '-'}</td>
      <td class="td-m" style="font-weight:600;color:${netColor}">${netLabel}</td>
    </tr>`;
  }).join('');

  // â”€â”€ Member management â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const memberRows = trip.members.map(m => {
    const lockIcon = m.is_locked ? 'Locked' : 'Lock';
    const lockLabel = m.is_locked ? 'Locked' : 'Lock';
    const linkedBadge = m.linked_user_id
      ? `<span style="font-size:10px;padding:1px 5px;background:var(--em-xl);color:var(--em);border-radius:8px;margin-left:3px" title="Linked to app user">Linked</span>`
      : '';
    const linkBtn = trip.isOwner && m.friend_id !== null
      ? `<button style="background:none;border:none;cursor:pointer;font-size:10px;color:var(--t2);padding:0 0 0 4px" onclick="tripShowLinkModal(${m.id},'${m.member_name.replace(/'/g,"\\'")}',${m.linked_user_id||'null'})" title="Link/Invite member">Link</button>`
      : '';
    return `<span style="display:inline-flex;align-items:center;gap:2px;background:var(--bg2);border:1px solid var(--br);border-radius:20px;padding:3px 10px;font-size:12px;margin:2px">
      ${m.member_name}${linkedBadge}
      ${m.friend_id !== null && trip.isOwner ? `<button style="background:none;border:none;cursor:pointer;font-size:11px;color:var(--t2);padding:0 0 0 2px" onclick="tripToggleLock(${m.id})" title="${lockLabel}">${lockIcon}</button>` : ''}
      ${linkBtn}
    </span>`;
  }).join('');

  const statusBadgeHtml = trip.status === 'completed'
    ? `<span style="font-size:11px;padding:3px 8px;background:var(--green-l);color:var(--green);border-radius:20px;font-weight:600">Completed</span>`
    : `<span style="font-size:11px;padding:3px 8px;background:var(--blue-l);color:var(--blue);border-radius:20px;font-weight:600">Active</span>`;

  const editingExp = _findTripExpenseById(_tripExpEditId);

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
        <button class="btn btn-g btn-sm" onclick="loadTrips()">Back</button>
        <div style="font-size:20px;font-weight:700;flex:1">${trip.name} ${statusBadgeHtml}</div>
        <button class="btn btn-s btn-sm" onclick="downloadTripDetailPdf()">PDF</button>
      </div>
      <div style="font-size:12px;color:var(--t2);margin-bottom:10px">${trip.end_date ? fmtDate(trip.start_date) + ' -> ' + fmtDate(trip.end_date) : 'From ' + fmtDate(trip.start_date)}</div>

      <!-- Member Summary -->
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px">
        ${Object.entries(peopleMap).map(([key, p]) => {
          const net = p.totalGave - p.totalShare;
          const netColor = net > 0.005 ? 'var(--green)' : net < -0.005 ? 'var(--red)' : 'var(--t3)';
          const netLabel = net > 0.005 ? `+${fmtCur(net)}` : net < -0.005 ? `-${fmtCur(Math.abs(net))}` : 'Settled';
          return `<div style="border:1px solid var(--line);border-radius:10px;padding:8px 12px;background:#fff;min-width:130px;flex:1">
            <div style="font-size:13px;font-weight:700;color:var(--t1);margin-bottom:5px">${p.name}</div>
            <div style="display:flex;gap:12px;flex-wrap:wrap">
              <div style="font-size:11px;color:var(--t3)">Paid<div style="font-size:13px;font-weight:600;color:var(--green)">${p.totalGave > 0 ? fmtCur(p.totalGave) : '&#8212;'}</div></div>
              <div style="font-size:11px;color:var(--t3)">Share<div style="font-size:13px;font-weight:600;color:var(--t1)">${fmtCur(p.totalShare)}</div></div>
              <div style="font-size:11px;color:var(--t3)">Net<div style="font-size:13px;font-weight:600;color:${netColor}">${netLabel}</div></div>
            </div>
          </div>`;
        }).join('')}
      </div>

      <div style="margin-bottom:14px">${memberRows}</div>

      <!-- Add Expense Form (only for edit-permission users) -->
      ${canMutateExpenses ? `<div class="card" style="margin-bottom:16px">
        <div class="card-title">${editingExp ? 'Edit Expense' : 'Add Expense'}</div>
        <div class="fg">
          <label class="fl">Date<input class="fi" type="date" id="teDate" value="${editingExp?.expense_date || todayStr()}"></label>
          <label class="fl">Amount (&#8377;)<input class="fi" type="number" step="0.01" id="teAmount" value="${editingExp?.amount || ''}" placeholder="0.00" oninput="tripHandleAmountChange()"></label>
          <label class="fl full">Details *<input class="fi" id="teDetails" value="${editingExp?.details || ''}" placeholder="e.g. Dinner, Hotel..."></label>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">Paid By</div>
          <div>${paidByChips}</div>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">Divide Between</div>
          <div id="tripDivChips">${divChips}</div>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">Split Mode</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">${splitChips}</div>
        </div>
        <div id="tripSplitInputs"></div>
        ${ccFormSection(editingExp ? _tripEditCcLink : null)}
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn btn-p" onclick="tripSaveExpense()">${editingExp ? 'Update' : 'Add Expense'}</button>
          ${editingExp ? `<button class="btn btn-g" onclick="_tripExpEditId=null;_tripExpMode='equal';_tripExpValues={};_tripEditCcTxnId=null;_tripEditCcLink=null;renderTripDetail()">Cancel</button>` : ''}
        </div>
      </div>` : ''}

      <!-- Expenses List -->
      <div style="font-size:14px;font-weight:700;margin-bottom:8px">Expenses</div>
      ${expensesHtml}

      <!-- Settlement Summary -->
      <div style="margin-top:20px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <div style="font-size:14px;font-weight:700">Settlement Summary</div>
          <div style="display:flex;gap:8px">
            ${trip.isOwner && trip.status === 'active' ? `<button class="btn btn-p btn-sm" onclick="tripFinalizeModal()">Finalize Trip</button>` : ''}
            ${trip.isOwner ? (trip.status === 'active' ? `<button class="btn btn-g btn-sm" onclick="tripMarkComplete()">Mark Complete</button>` : `<button class="btn btn-g btn-sm" onclick="tripMarkActive()">Re-open</button>`) : ''}
            ${trip.isOwner ? `<button class="btn-d" style="color:var(--red);font-size:12px" onclick="tripDelete()">Delete Trip</button>` : ''}
          </div>
        </div>
        <div class="table-wrap"><table>
          <thead><tr><th>Member</th><th class="td-m">Share (Owes)</th><th class="td-m">Paid</th><th class="td-m">Net Balance</th></tr></thead>
          <tbody>${settleRows}</tbody>
        </table></div>
      </div>
    </div>`;

  tripUpdateSplitInputs();
}

// â”€â”€ Trip form helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function tripSetPaidBy(key) {
  _tripExpPaidBy = key;
  // Simplest: just re-render (form state preserved in variables)
  const trip = _tripDetail;
  if (!trip) return;
  // Rebuild just the paid-by chips
  renderTripDetail();
}

function tripSelectOnlyMember(key) {
  if (_tripExpIsSettlement) return;
  _tripExpSel = new Set([key]);
  tripRefreshSelectionChips();
  tripSetSplitMode('equal');
}

function tripToggleMember(key) {
  if (_tripExpIsSettlement) {
    if (String(key) === String(_tripExpPaidBy)) {
      toast('Receiver must be different from paid by member', 'warning');
      return;
    }
    if (_tripExpSel.has(key)) _tripExpSel.delete(key);
    else _tripExpSel = new Set([key]);
  } else {
    if (_tripExpSel.has(key)) _tripExpSel.delete(key);
    else _tripExpSel.add(key);
  }
  tripRefreshSelectionChips();
  _tripExpValues = {};
  const amt = parseFloat((document.getElementById('teAmount') || document.getElementById('tripExpenseAmount'))?.value || 0);
  const people = _tripSelectedPeople();
  if (!_tripExpIsSettlement && people.length > 0 && amt > 0 && _tripExpMode !== 'equal') _tripExpValues = _autoFillSplitValues(_tripExpMode, people, amt);
  tripUpdateSplitInputs();
}

function tripSetSplitMode(mode) {
  _tripExpMode = mode;
  _tripExpValues = {};
  const amt = parseFloat((document.getElementById('teAmount') || document.getElementById('tripExpenseAmount'))?.value || 0);
  const people = _tripSelectedPeople();
  if (people.length > 0 && amt > 0) _tripExpValues = _autoFillSplitValues(mode, people, amt);
  document.querySelectorAll('.split-mode-chip').forEach(c => c.classList.toggle('active', c.dataset.mode === mode));
  tripUpdateSplitInputs();
}

function tripBulkToggleMember(key) {
  if (_tripBulkSel.has(key)) _tripBulkSel.delete(key);
  else _tripBulkSel.add(key);
  const container = document.getElementById('tripBulkDivChips');
  if (container) {
    container.querySelectorAll('.fr-chip').forEach((btn) => {
      const match = btn.getAttribute('onclick')?.match(/tripBulkToggleMember\('(.+?)'\)/);
      if (!match) return;
      const chipKey = match[1];
      const selected = _tripBulkSel.has(chipKey);
      btn.classList.toggle('sel', selected);
      const cbox = btn.querySelector('.cbox');
      if (cbox) { cbox.classList.toggle('chk', selected); cbox.innerHTML = selected ? '&#10003;' : ''; }
    });
  }
  _tripBulkValues = {};
  const people = _tripBulkSelectedPeople();
  const baseAmount = _tripBulkMode === 'fraction' ? 1 : 100;
  if (people.length > 0 && _tripBulkMode !== 'equal') _tripBulkValues = _autoFillSplitValues(_tripBulkMode, people, baseAmount);
  tripBulkUpdateInputs();
}

function tripBulkSetSplitMode(mode) {
  _tripBulkMode = mode;
  _tripBulkValues = {};
  const people = _tripBulkSelectedPeople();
  const baseAmount = mode === 'fraction' ? 1 : 100;
  if (people.length > 0 && mode !== 'equal') _tripBulkValues = _autoFillSplitValues(mode, people, baseAmount);
  document.querySelectorAll('.trip-bulk-split-mode-chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.mode === mode));
  tripBulkUpdateInputs();
}

function tripHandleAmountChange() {
  const totalInput = document.getElementById('teAmount') || document.getElementById('tripExpenseAmount');
  const amt = parseFloat(totalInput?.value || 0);
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const originalCurrencyInput = document.getElementById('tripExpenseOrigCurrency');
  const originalAmountInput = document.getElementById('tripExpenseOrigAmount');
  const rateInput = document.getElementById('tripExpenseConversionRateView');
  if (originalCurrencyInput && originalAmountInput) {
    if (!tripSavedConversion && (originalCurrencyInput.value || defaultCurrencyCode) === defaultCurrencyCode) {
      if (rateInput) rateInput.value = formatTripCurrencyHint(defaultCurrencyCode);
      if (totalInput) originalAmountInput.value = totalInput.value || '';
    } else if (rateInput) {
      rateInput.value = formatTripCurrencyHintWithRate(originalCurrencyInput.value, getTripExpenseEffectiveRate(originalCurrencyInput.value));
    }
  }
  const people = _tripSelectedPeople();
  if (!_tripExpIsSettlement && _tripExpMode !== 'equal' && Object.keys(_tripExpValues || {}).length === 0) {
    _tripExpValues = {};
    if (people.length > 0 && amt > 0) _tripExpValues = _autoFillSplitValues(_tripExpMode, people, amt);
  }
  tripUpdateSplitInputs();
}

function _tripSelectedPeople() {
  return _tripSelectedPeopleFrom(_tripExpSel);
}

function _tripSelectedPeopleFrom(selection) {
  if (!_tripDetail) return [];
  return _tripDetail.members
    .filter(m => {
      const key = _memberKey(m);
      return selection.has(key);
    })
    .map(m => {
      const key = _memberKey(m);
      return { key, name: m.member_name };
    });
}

function _tripBulkSelectedPeople() {
  return _tripSelectedPeopleFrom(_tripBulkSel);
}

function tripUpdateSplitInputs() {
  const el = document.getElementById('tripSplitInputs') || document.getElementById('tripExpenseSplitInputs');
  if (!el) return;
  const amt = parseFloat((document.getElementById('teAmount') || document.getElementById('tripExpenseAmount'))?.value || 0);
  const people = _tripSelectedPeople();
  if (people.length === 0 || amt <= 0) { el.innerHTML = ''; return; }

  if (_tripExpIsSettlement) {
    const receiverNames = people.map((person) => person.name).join(', ');
    el.innerHTML = `<div class="preview-box" style="margin-bottom:12px">This payment will move <b>${fmtCur(amt)}</b> from <b>${escHtml((_tripDetail?.members || []).find((member) => String(_memberKey(member)) === String(_tripExpPaidBy))?.member_name || 'selected payer')}</b> to <b>${escHtml(receiverNames)}</b>.</div>`;
    return;
  }

  if (_tripExpMode === 'equal' && people.length === 1) {
    el.innerHTML = `<div class="preview-box" style="margin-bottom:12px">Full share for <b>${escHtml(people[0].name)}</b> &middot; <b>${fmtCur(amt)}</b></div>`;
    return;
  }

  if (_tripExpMode === 'equal') {
    const pp = Math.round((amt / people.length) * 100) / 100;
    el.innerHTML = `<div class="preview-box" style="margin-bottom:12px">Split equally among <b>${people.length}</b> - Per person: <b>${fmtCur(pp)}</b></div>`;
    return;
  }

  const hints = { percent: '(%, total must be 100)', fraction: '(fraction, total must be 1.0)', amount: '(&#8377;, total must match)', parts: '(ratio, proportional)' };
  const rows = people.map(p => {
    const val = _tripExpValues[p.key] !== undefined ? _tripExpValues[p.key] : '';
    return `<tr>
      <td style="padding:4px 8px">${p.name}</td>
      <td style="padding:4px 8px"><input type="number" step="any" data-pkey="${p.key}" style="width:90px;padding:4px 6px;border:1px solid var(--br);border-radius:4px;background:var(--bg2);color:var(--t1)" value="${val}" oninput="tripOnSplitInput(this,'${p.key}')"></td>
    </tr>`;
  }).join('');

  const { valid, error } = computeShares(amt, _tripExpMode, people, _tripExpValues);
  const statusHtml = valid
    ? `<span style="color:var(--green);font-weight:600">Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>`;

  el.innerHTML = `<div style="margin-bottom:12px">
    <div style="font-size:12px;color:var(--t2);margin-bottom:6px">Enter values per person ${hints[_tripExpMode] || ''}</div>
    <table style="border-collapse:collapse"><tbody>${rows}</tbody>
      <tr id="tripSplitStatusRow"><td colspan="2" style="padding:6px 8px">${statusHtml}</td></tr>
    </table>
  </div>`;
}

function tripOnSplitInput(input, pkey) {
  _tripExpValues[pkey] = parseFloat(input.value) || 0;
  const statusRow = document.getElementById('tripSplitStatusRow');
  if (!statusRow) return;
  const amt = parseFloat((document.getElementById('teAmount') || document.getElementById('tripExpenseAmount'))?.value || 0);
  const people = _tripSelectedPeople();
  const { valid, error } = computeShares(amt, _tripExpMode, people, _tripExpValues);

  let balanceHtml = '';
  if (!valid && _tripExpMode !== 'equal' && _tripExpMode !== 'parts') {
    const othersSum = people.filter(p => p.key !== pkey).reduce((s, p) => s + (_tripExpValues[p.key] || 0), 0);
    const target = _tripExpMode === 'percent' ? 100 : _tripExpMode === 'fraction' ? 1 : amt;
    const remaining = Math.round((target - othersSum) * 10000) / 10000;
    if (remaining > 0) {
      const label = _tripExpMode === 'percent' ? `${remaining}%` : _tripExpMode === 'fraction' ? remaining : fmtCur(remaining);
      balanceHtml = ` &nbsp;<button style="font-size:11px;padding:2px 8px;border:1px solid var(--br);border-radius:4px;background:var(--bg2);cursor:pointer;color:var(--t1)" onclick="tripSetRemaining('${pkey}',${remaining})">Set balance: ${label}</button>`;
    }
  }

  statusRow.querySelector('td').innerHTML = valid
    ? `<span style="color:var(--green);font-weight:600">Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>${balanceHtml}`;
}

function tripSetRemaining(pkey, remaining) {
  _tripExpValues[pkey] = remaining;
  const input = document.querySelector(`#tripSplitInputs input[data-pkey="${pkey}"]`);
  if (input) input.value = remaining;
  const statusRow = document.getElementById('tripSplitStatusRow');
  if (!statusRow) return;
  const amt = parseFloat((document.getElementById('teAmount') || document.getElementById('tripExpenseAmount'))?.value || 0);
  const people = _tripSelectedPeople();
  const { valid, error } = computeShares(amt, _tripExpMode, people, _tripExpValues);
  statusRow.querySelector('td').innerHTML = valid
    ? `<span style="color:var(--green);font-weight:600">Valid split</span>`
    : `<span style="color:var(--red)">${error}</span>`;
}

function tripBulkUpdateInputs() {
  const el = document.getElementById('tripBulkSplitInputs');
  if (!el) return;
  const people = _tripBulkSelectedPeople();
  if (people.length === 0) {
    el.innerHTML = '<div style="font-size:12px;color:var(--t3)">Select at least one member to update trip shares.</div>';
    return;
  }
  if (_tripBulkMode === 'equal') {
    const sample = computeShares(100, 'equal', people, {});
    const preview = sample.valid && sample.shares.length
      ? sample.shares.map((share) => `${share.name}: ${share.share.toFixed(2)}%`).join(' | ')
      : '';
    el.innerHTML = `<div class="preview-box" style="margin-bottom:12px">Every trip expense will be split equally among <b>${people.length}</b> members.${preview ? `<div style="margin-top:6px;color:var(--t2)">${preview}</div>` : ''}</div>`;
    return;
  }
  const baseAmount = _tripBulkMode === 'fraction' ? 1 : 100;
  const hints = { percent: '(%, total must be 100)', fraction: '(fraction, total must be 1.0)', parts: '(ratio, proportional)' };
  const rows = people.map((person) => {
    const val = _tripBulkValues[person.key] !== undefined ? _tripBulkValues[person.key] : '';
    return `<tr>
      <td style="padding:4px 8px">${person.name}</td>
      <td style="padding:4px 8px"><input type="number" step="any" data-pkey="${person.key}" style="width:90px;padding:4px 6px;border:1px solid var(--br);border-radius:4px;background:var(--bg2);color:var(--t1)" value="${val}" oninput="tripBulkOnSplitInput(this,'${person.key}')"></td>
    </tr>`;
  }).join('');
  const { valid, error } = computeShares(baseAmount, _tripBulkMode, people, _tripBulkValues);
  const statusHtml = valid
    ? '<span style="color:var(--green);font-weight:600">Valid bulk share rule</span>'
    : `<span style="color:var(--red)">${error}</span>`;
  el.innerHTML = `<div style="margin-bottom:12px">
    <div style="font-size:12px;color:var(--t2);margin-bottom:6px">Enter values per person ${hints[_tripBulkMode] || ''}</div>
    <table style="border-collapse:collapse"><tbody>${rows}</tbody>
      <tr id="tripBulkSplitStatusRow"><td colspan="2" style="padding:6px 8px">${statusHtml}</td></tr>
    </table>
  </div>`;
}

function tripBulkOnSplitInput(input, pkey) {
  _tripBulkValues[pkey] = parseFloat(input.value) || 0;
  const statusRow = document.getElementById('tripBulkSplitStatusRow');
  if (!statusRow) return;
  const people = _tripBulkSelectedPeople();
  const baseAmount = _tripBulkMode === 'fraction' ? 1 : 100;
  const { valid, error } = computeShares(baseAmount, _tripBulkMode, people, _tripBulkValues);
  statusRow.querySelector('td').innerHTML = valid
    ? '<span style="color:var(--green);font-weight:600">Valid bulk share rule</span>'
    : `<span style="color:var(--red)">${error}</span>`;
}

function showTripBulkShareModal() {
  if (!_tripDetail) return;
  const members = _tripDetail.members || [];
  if (!members.length) {
    toast('Add trip members first', 'warning');
    return;
  }
  if (!(_tripDetail.expenses || []).length) {
    toast('No trip expenses to update', 'warning');
    return;
  }
  _tripBulkSel = new Set(members.map((member) => _memberKey(member)));
  _tripBulkMode = 'equal';
  _tripBulkValues = {};
  const participantChips = members.map((member) => {
    const key = _memberKey(member);
    const selected = _tripBulkSel.has(key);
    return `<button type="button" class="fr-chip ${selected ? 'sel' : ''}" onclick="tripBulkToggleMember('${key}')">
      <span class="cbox ${selected ? 'chk' : ''}">${selected ? '&#10003;' : ''}</span>${escHtml(member.member_name)}
    </button>`;
  }).join('');
  const splitModeChips = TRIP_BULK_SPLIT_MODES.map((mode) =>
    `<button class="chip trip-bulk-split-mode-chip ${_tripBulkMode === mode.key ? 'active' : ''}" data-mode="${mode.key}" onclick="tripBulkSetSplitMode('${mode.key}')">${mode.label}</button>`
  ).join('');
  openModal('Bulk Update Trip Shares', `
    <div style="font-size:12px;color:var(--t2);line-height:1.5;margin-bottom:14px">
      Apply one split rule to <b>${(_tripDetail.expenses || []).length}</b> expenses in this trip. This updates only the split mode and member shares for every expense. Amount, details, date, and paid by stay unchanged.
    </div>
    <div class="card" style="padding:14px 16px">
      <div style="font-size:13px;font-weight:700;margin-bottom:8px">Share Expense With Members</div>
      <div id="tripBulkDivChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">${participantChips}</div>
      <div style="font-size:12px;color:var(--t2);margin-bottom:6px">Split Mode</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px">${splitModeChips}</div>
      <div id="tripBulkSplitInputs"></div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveTripBulkShareModal()">Update All Expenses</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `);
  tripBulkUpdateInputs();
}

async function saveTripBulkShareModal() {
  if (!_selectedTripId) return;
  const people = _tripBulkSelectedPeople();
  if (!people.length) {
    toast('Select at least one member', 'warning');
    return;
  }
  const baseAmount = _tripBulkMode === 'fraction' ? 1 : 100;
  const { valid, error } = computeShares(baseAmount, _tripBulkMode, people, _tripBulkValues);
  if (!valid) {
    toast(error || 'Invalid bulk share rule', 'warning');
    return;
  }
  const result = await api(`/api/trips/${_selectedTripId}/expenses/bulk-share`, {
    method: 'POST',
    body: {
      split_mode: _tripBulkMode,
      member_keys: people.map((person) => person.key),
      split_values: _tripBulkValues,
    },
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  closeModal();
  toast('Trip shares updated for all expenses', 'success');
  await openTripDetail(_selectedTripId);
}

async function tripSaveExpense() {
  const details = document.getElementById('teDetails').value.trim();
  const amt = parseFloat(document.getElementById('teAmount').value);
  const date = document.getElementById('teDate').value || todayStr();
  if (!details) { toast('Enter details', 'warning'); return; }
  if (!amt || amt <= 0) { toast('Enter a valid amount', 'warning'); return; }
  if (_tripExpSel.size === 0) { toast('Select at least one person', 'warning'); return; }

  const people = _tripSelectedPeople();
  const { valid, error, shares } = computeShares(amt, _tripExpMode, people, _tripExpValues);
  if (!valid) { toast(error || 'Invalid split', 'warning'); return; }

  const paidByName = _tripDetail.members.find(m => {
    const key = _memberKey(m);
    return key === _tripExpPaidBy;
  })?.member_name || 'Unknown';

  const body = {
    paid_by_key: _tripExpPaidBy,
    paid_by_name: paidByName,
    details, amount: amt, expense_date: date,
    split_mode: _tripExpMode,
    split_values: _tripExpMode !== 'equal' ? _tripExpValues : null,
    splits: shares.map(s => ({ member_key: s.key, member_name: s.name, share_amount: s.share })),
  };

  if (_tripExpEditId) {
    await api(`/api/trips/${_selectedTripId}/expenses/${_tripExpEditId}`, { method: 'PUT', body });
    const ccChecked = document.getElementById('ccLink')?.checked;
    if (ccChecked) {
      const cardId = parseInt(document.getElementById('ccLinkCard')?.value);
      const discPct = parseFloat(document.getElementById('ccLinkDisc')?.value) || 0;
      if (_tripEditCcTxnId && _tripEditCcLink?.card_id == cardId) {
        await api(`/api/cc/txns/${_tripEditCcTxnId}`, { method: 'PUT', body: { discount_pct: discPct, txn_date: date, description: details, amount: amt } });
      } else {
        if (_tripEditCcTxnId) await api(`/api/cc/txns/${_tripEditCcTxnId}`, { method: 'DELETE' });
        await saveCcLinkIfChecked(details, amt, date, 'trip', _tripExpEditId);
      }
    } else if (_tripEditCcTxnId) {
      await api(`/api/cc/txns/${_tripEditCcTxnId}`, { method: 'DELETE' });
    }
    toast('Expense updated', 'success');
  } else {
    const r = await api(`/api/trips/${_selectedTripId}/expenses`, { method: 'POST', body });
    await saveCcLinkIfChecked(details, amt, date, 'trip', r?.id);
    toast('Expense added', 'success');
  }

  _tripExpEditId = null;
  _tripExpMode = 'equal';
  _tripExpValues = {};
  _tripEditCcTxnId = null;
  _tripEditCcLink = null;
  await openTripDetail(_selectedTripId);
}

async function tripEditExpense(expId) {
  const exp = _findTripExpenseById(expId);
  if (!exp) return;
  _tripExpEditId = exp.id;
  _tripExpPaidBy = exp.paid_by_key;
  _tripExpMode = exp.split_mode || 'equal';
  _tripExpSel = new Set(exp.splits.map(s => s.member_key));
  const editPeople = (exp.splits || []).map(s => ({ key: s.member_key, name: s.member_name, share: s.share_amount }));
  _tripExpValues = _normalizeStoredSplitValues(_tripExpMode, exp.split_values, editPeople) || _restoreSplitValues(
    _tripExpMode,
    editPeople,
    parseFloat(exp.amount) || 0
  );
  _tripEditCcTxnId = null;
  _tripEditCcLink = null;
  await getCcCardsForForm();
  const ccData = await api(`/api/cc/txns/by-source?source=trip&source_id=${expId}`);
  if (ccData?.txn) {
    _tripEditCcLink = ccData.txn;
    _tripEditCcTxnId = ccData.txn.id;
  }
  renderTripDetail();
  document.getElementById('main').scrollTop = 0;
}

async function tripDeleteExpense(expId) {
  if (!await confirmDialog('Delete this expense?')) return;
  await api(`/api/trips/${_selectedTripId}/expenses/${expId}`, { method: 'DELETE' });
  toast('Deleted', 'success');
  await openTripDetail(_selectedTripId);
}

async function tripToggleLock(memberId) {
  await api(`/api/trips/${_selectedTripId}/members/${memberId}/lock`, { method: 'PUT' });
  await openTripDetail(_selectedTripId);
}

async function tripMarkComplete() {
  await api(`/api/trips/${_selectedTripId}`, { method: 'PUT', body: { status: 'completed' } });
  await openTripDetail(_selectedTripId);
  toast('Trip marked as completed', 'success');
}

async function tripMarkActive() {
  await api(`/api/trips/${_selectedTripId}`, { method: 'PUT', body: { status: 'active' } });
  await openTripDetail(_selectedTripId);
  toast('Trip re-opened', 'success');
}

async function tripDelete() {
  if (!await confirmDialog(`Delete trip "${_tripDetail.name}" and all its expenses?`)) return;
  await api(`/api/trips/${_selectedTripId}`, { method: 'DELETE' });
  toast('Trip deleted', 'success');
  loadTrips();
}

// â”€â”€ Finalize Trip â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function tripFinalizeModal() {
  if (!_expenseCategories.length) await loadExpenseCategories();
  const trip = _tripDetail;
  const liveFriendsData = await api('/api/live-split/friends');
  _tripFinalizeLiveFriends = liveFriendsData?.friends || [];
  _tripFinalizePreview = buildTripSettlementPreview(trip, _tripFinalizeLiveFriends);

  const previewRows = _tripFinalizePreview.map((person) => {
    const isSelf = !!person.isSelf;
    const needsSettlement = Math.abs(person.net) > 0.005;
    const alreadyPaidText = person.totalGave > 0.005 ? fmtCur(person.totalGave) : fmtCur(0);
    const action = isSelf
      ? (person.totalShare > 0 ? `Only your share ${fmtCur(person.totalShare)} will go to Expenses` : 'No expense to add')
      : !needsSettlement
        ? 'Already settled'
        : person.net < -0.005
          ? `${person.name} owes you ${fmtCur(Math.abs(person.net))}`
          : `You owe ${person.name} ${fmtCur(person.net)}`;
    const liveFriendOptions = ['<option value="">Skip Live Split</option>']
      .concat(_tripFinalizeLiveFriends.map((friend) => `<option value="${friend.id}" ${Number(person.liveSplitFriendId || 0) === Number(friend.id) ? 'selected' : ''}>${escHtml(friend.name || '')}</option>`))
      .join('');
    return `<tr>
      <td style="padding:8px 8px;font-weight:700">${escHtml(person.name)}</td>
      <td style="padding:8px 8px;font-size:12px;color:var(--t2);font-family:var(--mono)">${fmtCur(person.totalShare)}</td>
      <td style="padding:8px 8px;font-size:12px;color:var(--t2);font-family:var(--mono)">${alreadyPaidText}</td>
      <td style="padding:8px 8px;font-size:12px;color:${person.net < -0.005 ? 'var(--green)' : person.net > 0.005 ? 'var(--red)' : 'var(--t3)'};font-weight:700">${needsSettlement ? fmtCur(Math.abs(person.net)) : 'Settled'}</td>
      <td style="padding:8px 8px;font-size:12px;color:var(--t2)">${action}</td>
      <td style="padding:8px 8px">
        ${isSelf || !needsSettlement ? '<span style="font-size:12px;color:var(--t3)">-</span>' : `<select class="fi" id="tfLiveFriend_${escHtml(person.key)}" style="min-width:180px;padding:8px 10px" onchange='updateTripFinalizeLiveFriend(${JSON.stringify(person.key)}, this.value)'>${liveFriendOptions}</select>`}
      </td>
    </tr>`;
  }).join('');
  const mobileRows = _tripFinalizePreview.map((person) => {
    const isSelf = !!person.isSelf;
    const needsSettlement = Math.abs(person.net) > 0.005;
    const action = isSelf
      ? (person.totalShare > 0 ? `Your share ${fmtCur(person.totalShare)} will go to Expenses` : 'No expense to add')
      : !needsSettlement
        ? 'Already settled'
        : person.net < -0.005
          ? `${person.name} owes you ${fmtCur(Math.abs(person.net))}`
          : `You owe ${person.name} ${fmtCur(person.net)}`;
    const liveFriendOptions = ['<option value="">Skip Live Split</option>']
      .concat(_tripFinalizeLiveFriends.map((friend) => `<option value="${friend.id}" ${Number(person.liveSplitFriendId || 0) === Number(friend.id) ? 'selected' : ''}>${escHtml(friend.name || '')}</option>`))
      .join('');
    return `
      <div class="trip-settlement-person-card">
        <div class="trip-settlement-person-top">
          <div class="trip-settlement-person-name">${escHtml(person.name)}</div>
          <div class="trip-settlement-person-net ${person.net < -0.005 ? 'positive' : person.net > 0.005 ? 'negative' : ''}">
            ${needsSettlement ? fmtCur(Math.abs(person.net)) : 'Settled'}
          </div>
        </div>
        <div class="trip-settlement-person-stats">
          <div class="trip-settlement-stat-chip">
            <span>Share</span>
            <strong>${fmtCur(person.totalShare)}</strong>
          </div>
          <div class="trip-settlement-stat-chip">
            <span>Paid</span>
            <strong>${fmtCur(person.totalGave)}</strong>
          </div>
        </div>
        <div class="trip-settlement-person-action">${escHtml(action)}</div>
        ${isSelf || !needsSettlement ? '' : `
          <label class="fl trip-settlement-friend-field">
            Live Split Friend
            <select class="fi" onchange='updateTripFinalizeLiveFriend(${JSON.stringify(person.key)}, this.value)'>${liveFriendOptions}</select>
          </label>
        `}
      </div>`;
  }).join('');

  window.__modalClassName = 'modal-wide trip-settlement-modal';
  openModal('Finalize Trip', `
    <div class="trip-settlement-shell">
    <div style="font-size:13px;color:var(--t2);margin-bottom:12px">
      This will add only your share to Expenses and can send each selected member's remaining trip balance to Live Split. Any amount a member already paid is automatically adjusted in the net.
    </div>
    <div class="table-wrap trip-settlement-table-wrap">
      <table style="border-collapse:collapse;width:100%;margin-bottom:0">
        <thead>
          <tr>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Member</th>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Share</th>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Paid</th>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Net</th>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Action</th>
            <th style="text-align:left;padding:4px 8px;font-size:11px;color:var(--t3)">Live Split Friend</th>
          </tr>
        </thead>
        <tbody>${previewRows}</tbody>
      </table>
    </div>
    <div class="trip-settlement-mobile-list">${mobileRows}</div>
    <label class="trip-settlement-toggle">
      <input type="checkbox" id="tfAddSelfExpense" checked style="margin-top:3px">
      <span>
        <span style="display:block;font-size:13px;font-weight:700">Add my share to Expenses</span>
        <span style="display:block;font-size:12px;color:var(--t2);margin-top:2px">Only your own share is added, not the full trip total.</span>
      </span>
    </label>
    <div style="margin-bottom:14px">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:8px">MY EXPENSE TYPE</div>
      <div style="display:flex;gap:8px">
        <button id="tfTypeFair" class="chip active" onclick="document.getElementById('tfTypeFair').classList.add('active');document.getElementById('tfTypeExtra').classList.remove('active')">Fair / Regular</button>
        <button id="tfTypeExtra" class="chip" onclick="document.getElementById('tfTypeExtra').classList.add('active');document.getElementById('tfTypeFair').classList.remove('active')">Extra / Non-essential</button>
      </div>
    </div>
    <label class="fl full" style="margin-bottom:14px">My Expense Category
      <input class="fi" id="tfCategory" list="expenseCategoryList" placeholder="e.g. Travel, Hotel, Food">
      <datalist id="expenseCategoryList">${_expenseCategories.map((cat) => `<option value="${escHtml(cat)}"></option>`).join('')}</datalist>
    </label>
    <label class="fl full" style="margin-bottom:14px">Settlement Date
      <input class="fi" type="date" id="tfDate" value="${todayStr()}">
    </label>
    <div class="fa">
      <button class="btn btn-p" onclick="doFinalizeTrip()">Save Settlement</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
    </div>`);
  window.__modalClassName = '';
}

async function showTripSettlementModal(tripId = null) {
  const targetId = Number(tripId || _selectedTripId || _tripDetail?.id || 0);
  if (!(targetId > 0)) {
    toast('Select a trip first.', 'warn');
    return;
  }
  if (!_tripDetail || String(_tripDetail.id) !== String(targetId)) {
    const data = await api(`/api/trips/${targetId}`);
    _selectedTripId = targetId;
    _tripDetail = data?.trip || null;
  }
  if (!_tripDetail) {
    toast('Trip details could not be loaded.', 'error');
    return;
  }
  await tripFinalizeModal();
}

function tripSettlementNameKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function tripSettlementFirstToken(value) {
  return tripSettlementNameKey(value).split(' ')[0] || '';
}

function detectTripSettlementSelfKey(trip) {
  const members = trip?.members || [];
  const currentName = String(_currentUser?.display_name || _currentUser?.name || '').trim();
  const currentUsername = String(_currentUser?.username || '').trim();
  const candidates = [currentName, currentUsername].map(tripSettlementNameKey).filter(Boolean);
  const candidateTokens = [currentName, currentUsername].map(tripSettlementFirstToken).filter(Boolean);

  const directMatch = members.find((member) => {
    const memberName = tripSettlementNameKey(member?.member_name);
    return memberName && candidates.includes(memberName);
  });
  if (directMatch) return String(_memberKey(directMatch));

  const tokenMatch = members.find((member) => {
    const memberToken = tripSettlementFirstToken(member?.member_name);
    return memberToken && candidateTokens.includes(memberToken);
  });
  if (tokenMatch) return String(_memberKey(tokenMatch));

  return members[0] ? String(_memberKey(members[0])) : 'self';
}

function buildTripSettlementPreview(trip, liveSplitFriends = []) {
  const members = trip?.members || [];
  const expenses = trip?.expenses || [];
  const selfMemberKey = detectTripSettlementSelfKey(trip);
  const memberByName = new Map();
  const rows = members.map((member) => {
    const key = String(_memberKey(member));
    const uiKey = String(member?.id ?? key);
    const row = {
      key,
      uiKey,
      name: String(member?.member_name || '').trim() || 'Member',
      totalShare: 0,
      totalGave: 0,
      totalReceivedSettlement: 0,
      liveSplitFriendId: null,
      isSelf: key === selfMemberKey,
    };
    memberByName.set(tripSettlementNameKey(row.name), row);
    return row;
  });
  const rowByUiKey = new Map(rows.map((row) => [String(row.uiKey), row]));
  const rowByFallbackKey = new Map(rows.map((row, index) => [String(_memberKey(members[index]) || row.key), row]));

  expenses.forEach((expense) => {
    const settlementMode = String(expense?.split_mode || '').trim().toLowerCase() === 'settlement';
    (expense.splits || []).forEach((split) => {
      const target = rowByUiKey.get(String(split?.member_key || ''))
        || rowByFallbackKey.get(String(split?.member_key || ''))
        || memberByName.get(tripSettlementNameKey(split?.member_name || ''));
      if (!target) return;
      if (settlementMode) target.totalReceivedSettlement += Number(split?.share_amount || 0);
      else target.totalShare += Number(split?.share_amount || 0);
    });
    const payer = rowByUiKey.get(String(expense?.paid_by_key || ''))
      || rowByFallbackKey.get(String(expense?.paid_by_key || ''))
      || memberByName.get(tripSettlementNameKey(expense?.paid_by_name || ''));
    if (payer) payer.totalGave += Number(expense?.amount || 0);
  });

  return rows.map((row) => {
    const matchedLiveFriend = (liveSplitFriends || []).find((friend) => tripSettlementNameKey(friend?.name) === tripSettlementNameKey(row.name)) || null;
    return {
      ...row,
      totalShare: Math.round(Number(row.totalShare || 0) * 100) / 100,
      totalGave: Math.round(Number(row.totalGave || 0) * 100) / 100,
      totalReceivedSettlement: Math.round(Number(row.totalReceivedSettlement || 0) * 100) / 100,
      net: Math.round((Number(row.totalGave || 0) - Number(row.totalShare || 0) - Number(row.totalReceivedSettlement || 0)) * 100) / 100,
      liveSplitFriendId: matchedLiveFriend ? Number(matchedLiveFriend.id) : null,
    };
  });
}

function updateTripFinalizeLiveFriend(personKey, friendId) {
  const row = (_tripFinalizePreview || []).find((item) => String(item.key) === String(personKey));
  if (!row) return;
  row.liveSplitFriendId = Number(friendId || 0) || null;
}

async function ensureTripMembersAsFriends(trip) {
  const missingLinkedMembers = (trip.members || []).filter(
    (member) => member.linked_user_id && (member.friend_id === null || member.friend_id === undefined)
  );
  if (!missingLinkedMembers.length) return {};

  const normalizeName = (value) => String(value || '').trim().toLowerCase();
  let friends = (await api('/api/friends'))?.friends || [];
  const friendIdByName = new Map(friends.map((friend) => [normalizeName(friend.name), Number(friend.id)]));
  const ensured = {};

  for (const member of missingLinkedMembers) {
    const key = _memberKey(member);
    const memberName = String(member.member_name || '').trim();
    if (!memberName) continue;
    const normalized = normalizeName(memberName);
    let friendId = friendIdByName.get(normalized);
    if (!friendId) {
      const created = await api('/api/friends', { method: 'POST', body: { name: memberName } });
      if (created?.id) {
        friendId = Number(created.id);
        friendIdByName.set(normalized, friendId);
      } else {
        friends = (await api('/api/friends'))?.friends || [];
        const found = friends.find((friend) => normalizeName(friend.name) === normalized);
        if (found) {
          friendId = Number(found.id);
          friendIdByName.set(normalized, friendId);
        }
      }
    }
    if (friendId) ensured[key] = friendId;
  }

  return ensured;
}

async function doFinalizeTrip() {
  const trip = _tripDetail;
  const isExtra = document.getElementById('tfTypeExtra')?.classList.contains('active') || false;
  const category = document.getElementById('tfCategory')?.value.trim() || null;
  const addSelfExpense = !!document.getElementById('tfAddSelfExpense')?.checked;
  const txnDate = document.getElementById('tfDate')?.value || todayStr();
  const selfMember = (_tripFinalizePreview || []).find((person) => person.isSelf) || null;
  const liveSplitFriendIds = (_tripFinalizePreview || []).reduce((acc, person) => {
    if (!person.isSelf && Number(person.liveSplitFriendId || 0) > 0 && Math.abs(Number(person.net || 0)) > 0.005) {
      acc[person.key] = Number(person.liveSplitFriendId);
    }
    return acc;
  }, {});
  const isDetailView = !!document.querySelector('[data-trip-detail-view="1"]');
  await api(`/api/trips/${_selectedTripId}/finalize`, {
    method: 'POST',
    body: {
      is_extra: isExtra,
      category,
      txn_date: txnDate,
      add_self_expense: addSelfExpense,
      self_member_key: selfMember?.key || null,
      live_split_friend_ids: liveSplitFriendIds,
    },
  });

  closeModal();
  toast('Trip settlement saved to expenses and Live Split.', 'success', 5000);
  const tripId = _selectedTripId;
  await loadTrips();
  if (isDetailView && tripId) await openTripDetail(tripId);
}

// â”€â”€ Create Trip Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
let _newTripAppUsers = []; // { id, display_name, username } selected app users

async function showCreateTripModal() {
  _newTripAppUsers = [];
  const frData = await api('/api/friends');
  const friends = frData?.friends || [];
  const friendCheckboxes = friends.map(f =>
    `<label style="display:flex;align-items:center;gap:6px;padding:4px 0;cursor:pointer">
      <input type="checkbox" class="trip-member-cb" data-id="${f.id}" data-name="${escHtml(f.name)}"> ${escHtml(f.name)}
    </label>`
  ).join('') || '<div style="color:var(--t3);font-size:12px">No friends added yet.</div>';

  openModal('New Trip', `
    <div class="fg">
      <label class="fl full">Trip Name *
        <input class="fi" id="newTripName" placeholder="e.g. Goa 2025, Office Retreat...">
      </label>
      <label class="fl">Start Date *
        <input class="fi" type="date" id="newTripStart" value="${todayStr()}">
      </label>
      <label class="fl">End Date (optional)
        <input class="fi" type="date" id="newTripEnd">
      </label>
    </div>
    <div style="margin-top:12px">
      <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">Friends (from your list)</div>
      <div style="max-height:160px;overflow-y:auto;border:1px solid var(--br);border-radius:6px;padding:8px">${friendCheckboxes}</div>
    </div>
    <div style="margin-top:12px">
      <div style="font-size:13px;font-weight:600;color:var(--t2);margin-bottom:6px">App Users <span style="font-weight:400;color:var(--t3);font-size:11px">- can see and edit this trip directly</span></div>
      <input class="fi" id="newTripUserQ" placeholder="Search by name or username..." oninput="newTripSearchUsers()" style="margin-bottom:6px">
      <div id="newTripUserResults" style="margin-bottom:6px"></div>
      <div id="newTripUserSelected" style="display:flex;flex-wrap:wrap;gap:6px"></div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="doCreateTrip()">Create Trip</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

let _newTripUserSearchTimer = null;
function newTripSearchUsers() {
  clearTimeout(_newTripUserSearchTimer);
  _newTripUserSearchTimer = setTimeout(async () => {
    const q = document.getElementById('newTripUserQ')?.value;
    const box = document.getElementById('newTripUserResults');
    if (!box) return;
    if (!q || q.length < 2) { box.innerHTML = ''; return; }
    const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
    const users = (data?.users || []).filter(u => !_newTripAppUsers.find(s => s.id === u.id));
    box.innerHTML = users.length === 0
      ? '<div style="font-size:12px;color:var(--t3)">No users found.</div>'
      : users.map(u =>
          `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 10px;border:1px solid var(--br);border-radius:8px;margin-bottom:4px;font-size:13px">
            <span>${escHtml(u.display_name)} <span style="color:var(--t3);font-size:11px">@${escHtml(u.username)}</span></span>
            <button class="btn btn-p btn-sm" onclick="newTripAddUser(${u.id},'${escHtml(u.display_name).replace(/'/g,"\\'")}','${escHtml(u.username)}')">Add</button>
          </div>`
        ).join('');
  }, 280);
}

function newTripAddUser(id, displayName, username) {
  if (_newTripAppUsers.find(u => u.id === id)) return;
  _newTripAppUsers.push({ id, display_name: displayName, username });
  document.getElementById('newTripUserQ').value = '';
  document.getElementById('newTripUserResults').innerHTML = '';
  _renderNewTripSelectedUsers();
}

function newTripRemoveUser(id) {
  _newTripAppUsers = _newTripAppUsers.filter(u => u.id !== id);
  _renderNewTripSelectedUsers();
}

function _renderNewTripSelectedUsers() {
  const box = document.getElementById('newTripUserSelected');
  if (!box) return;
  box.innerHTML = _newTripAppUsers.map(u =>
    `<span style="display:inline-flex;align-items:center;gap:5px;background:var(--em-xl);color:var(--em);border-radius:20px;padding:3px 10px;font-size:12px;font-weight:500">
      ${escHtml(u.display_name)}
      <button style="background:none;border:none;cursor:pointer;color:var(--em);font-size:13px;line-height:1;padding:0" onclick="newTripRemoveUser(${u.id})">x</button>
    </span>`
  ).join('');
}

async function doCreateTrip() {
  const name = document.getElementById('newTripName').value.trim();
  const start_date = document.getElementById('newTripStart').value;
  const end_date = document.getElementById('newTripEnd').value || null;
  if (!name) { toast('Enter a trip name', 'warning'); return; }
  if (!start_date) { toast('Select a start date', 'warning'); return; }

  const members = [];
  document.querySelectorAll('.trip-member-cb:checked').forEach(cb => {
    members.push({ friend_id: parseInt(cb.dataset.id), member_name: cb.dataset.name });
  });
  // Add selected app users as members (no friend_id, with linked_user_id)
  _newTripAppUsers.forEach(u => {
    members.push({ friend_id: null, member_name: u.display_name, linked_user_id: u.id, permission: 'edit' });
  });

  const result = await api('/api/trips', { method: 'POST', body: { name, start_date, end_date, members } });
  if (result?.success) {
    closeModal();
    toast('Trip created!', 'success');
    await openTripDetail(result.id);
  } else {
    toast(result?.error || 'Failed to create trip', 'error');
  }
}

// â”€â”€ Trip: Link member to app user / invite â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function tripShowLinkModal(memberId, memberName, linkedUserId) {
  openModal(`Share: ${memberName}`, `
    <p style="font-size:13px;color:var(--t2);margin-bottom:14px">Link this member slot to an existing app user, or generate an invite link for someone without an account.</p>
    ${linkedUserId ? `<div style="background:var(--em-xl);border-radius:8px;padding:10px 14px;font-size:13px;color:var(--em);margin-bottom:12px">Currently linked to an app user. <button class="btn-d" style="color:var(--red)" onclick="tripUnlinkMember(${memberId})">Unlink</button></div>` : ''}
    <div style="margin-bottom:14px">
      <label class="fl">Search app users
        <input class="fi" id="userSearchQ" placeholder="Type username or name..." oninput="tripSearchUsers()">
      </label>
      <div id="userSearchResults" style="margin-top:6px"></div>
    </div>
    <div style="border-top:1px solid var(--br);padding-top:14px;margin-top:4px">
      <div style="font-size:13px;font-weight:600;margin-bottom:8px">Or generate an invite link</div>
      <div style="font-size:12px;color:var(--t3);margin-bottom:8px">Anyone who opens the link and logs in will be linked to "${memberName}".</div>
      <button class="btn btn-g btn-sm" onclick="tripGenerateInvite(${memberId})">Generate Invite Link</button>
      <div id="inviteLinkBox" style="margin-top:10px"></div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>
    <input type="hidden" id="linkMemberId" value="${memberId}">
    <input type="hidden" id="linkPermission" value="edit">
    <div style="margin-top:10px;font-size:12px;color:var(--t2)">
      Permission:
      <button id="permEdit" class="chip active" style="font-size:11px" onclick="document.getElementById('permEdit').classList.add('active');document.getElementById('permView').classList.remove('active');document.getElementById('linkPermission').value='edit'">Can Edit</button>
      <button id="permView" class="chip" style="font-size:11px" onclick="document.getElementById('permView').classList.add('active');document.getElementById('permEdit').classList.remove('active');document.getElementById('linkPermission').value='view'">View Only</button>
    </div>`);
}

let _userSearchTimeout = null;
function tripSearchUsers() {
  clearTimeout(_userSearchTimeout);
  _userSearchTimeout = setTimeout(async () => {
    const q = document.getElementById('userSearchQ')?.value;
    if (!q || q.length < 2) { document.getElementById('userSearchResults').innerHTML = ''; return; }
    const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
    const users = data?.users || [];
    document.getElementById('userSearchResults').innerHTML = users.length === 0
      ? '<div style="font-size:12px;color:var(--t3)">No users found.</div>'
      : users.map(u => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;border:1px solid var(--br);border-radius:8px;margin-bottom:4px;font-size:13px">
          <span>${escHtml(u.display_name)} <span style="color:var(--t3);font-size:11px">@${escHtml(u.username)}</span></span>
          <button class="btn btn-p btn-sm" onclick="tripLinkMember(${u.id})">Link</button>
        </div>`).join('');
  }, 300);
}

async function tripLinkMember(linkedUserId) {
  const memberId = parseInt(document.getElementById('linkMemberId').value);
  const permission = document.getElementById('linkPermission').value || 'edit';
  const r = await api(`/api/trips/${_selectedTripId}/members/${memberId}/link`, { method: 'PUT', body: { linked_user_id: linkedUserId, permission } });
  if (r?.success) { closeModal(); toast('Member linked to app user', 'success'); await openTripDetail(_selectedTripId); }
  else toast(r?.error || 'Failed', 'error');
}

async function tripUnlinkMember(memberId) {
  const r = await api(`/api/trips/${_selectedTripId}/members/${memberId}/link`, { method: 'PUT', body: { linked_user_id: null } });
  if (r?.success) { closeModal(); toast('Member unlinked', 'success'); await openTripDetail(_selectedTripId); }
  else toast(r?.error || 'Failed', 'error');
}

async function tripGenerateInvite(memberId) {
  const r = await api(`/api/trips/${_selectedTripId}/invite/${memberId}`, { method: 'POST' });
  if (!r?.token) { toast(r?.error || 'Failed to generate invite', 'error'); return; }
  const url = `${location.origin}/t/${r.token}`;
  document.getElementById('inviteLinkBox').innerHTML = `
    <div style="background:var(--bg);border:1px solid var(--br);border-radius:8px;padding:10px;font-size:12px">
      <div style="word-break:break-all;color:var(--em);margin-bottom:6px">${url}</div>
      <button class="btn btn-g btn-sm" onclick="navigator.clipboard.writeText('${url}').then(()=>toast('Copied!','success'))">Copy Link</button>
      <div style="font-size:11px;color:var(--t3);margin-top:4px">Expires in 7 days</div>
    </div>`;
}

// Personal trips override: simple own-trip CRUD with grouped expense details.
let tripsFilters = { search: '', status: 'all', category: 'all', transport: 'all', member: 'all' };
const TRIP_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];
const TRIP_CATEGORY_OPTIONS = ['Office Trip', 'Personal Trip', 'Family Trip'];
const TRIP_TRANSPORT_OPTIONS = ['Car', 'Bike', 'Bus', 'Train', 'Flight', 'Cab', 'Mixed', 'Other'];
const TRIP_GROUP_ORDER_STORAGE_KEY = 'expense-lite.trip-group-order.v1';
const TRIP_GROUP_COLLAPSE_STORAGE_KEY = 'expense-lite.trip-group-collapse.v1';
const TRIP_GROUP_SORT_STORAGE_KEY = 'expense-lite.trip-group-sort.v1';

function tripGroupTypeKey(type) {
  return String(type || '').trim().toLowerCase();
}

function readTripGroupStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch (_) {
    return {};
  }
}

function writeTripGroupStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value || {}));
}

function getTripGroupOrder(tripId) {
  const all = readTripGroupStorage(TRIP_GROUP_ORDER_STORAGE_KEY);
  return Array.isArray(all?.[tripId]) ? all[tripId] : [];
}

function setTripGroupOrder(tripId, order) {
  const all = readTripGroupStorage(TRIP_GROUP_ORDER_STORAGE_KEY);
  all[tripId] = Array.isArray(order) ? order : [];
  writeTripGroupStorage(TRIP_GROUP_ORDER_STORAGE_KEY, all);
}

function getTripCollapsedGroups(tripId, groups = []) {
  const all = readTripGroupStorage(TRIP_GROUP_COLLAPSE_STORAGE_KEY);
  if (Array.isArray(all?.[tripId])) return all[tripId];
  const defaultCollapsed = (groups || []).map((group) => tripGroupTypeKey(group.type));
  all[tripId] = defaultCollapsed;
  writeTripGroupStorage(TRIP_GROUP_COLLAPSE_STORAGE_KEY, all);
  return defaultCollapsed;
}

function setTripCollapsedGroups(tripId, collapsed) {
  const all = readTripGroupStorage(TRIP_GROUP_COLLAPSE_STORAGE_KEY);
  all[tripId] = Array.isArray(collapsed) ? collapsed : [];
  writeTripGroupStorage(TRIP_GROUP_COLLAPSE_STORAGE_KEY, all);
}

function getTripGroupSorts(tripId) {
  const all = readTripGroupStorage(TRIP_GROUP_SORT_STORAGE_KEY);
  return all?.[tripId] && typeof all[tripId] === 'object' ? all[tripId] : {};
}

function setTripGroupSorts(tripId, sorts) {
  const all = readTripGroupStorage(TRIP_GROUP_SORT_STORAGE_KEY);
  all[tripId] = sorts && typeof sorts === 'object' ? sorts : {};
  writeTripGroupStorage(TRIP_GROUP_SORT_STORAGE_KEY, all);
}

function getOrderedTripExpenseGroups(tripId, groups = []) {
  const savedOrder = getTripGroupOrder(tripId);
  const groupMap = new Map(groups.map((group) => [tripGroupTypeKey(group.type), group]));
  const ordered = [];
  savedOrder.forEach((typeKey) => {
    if (groupMap.has(typeKey)) {
      ordered.push(groupMap.get(typeKey));
      groupMap.delete(typeKey);
    }
  });
  groups.forEach((group) => {
    const typeKey = tripGroupTypeKey(group.type);
    if (groupMap.has(typeKey)) {
      ordered.push(group);
      groupMap.delete(typeKey);
    }
  });
  setTripGroupOrder(tripId, ordered.map((group) => tripGroupTypeKey(group.type)));
  return ordered;
}

function toggleTripExpenseGroupCollapse(groupType) {
  if (!_selectedTripId) return;
  const typeKey = tripGroupTypeKey(groupType);
  const collapsed = new Set(getTripCollapsedGroups(_selectedTripId));
  if (collapsed.has(typeKey)) collapsed.delete(typeKey);
  else collapsed.add(typeKey);
  setTripCollapsedGroups(_selectedTripId, [...collapsed]);
  renderTripDetail();
}

function moveTripExpenseGroup(groupType, direction) {
  if (!_selectedTripId || !_tripDetail?.expense_groups?.length) return;
  const typeKey = tripGroupTypeKey(groupType);
  const order = getOrderedTripExpenseGroups(_selectedTripId, _tripDetail.expense_groups).map((group) => tripGroupTypeKey(group.type));
  const index = order.indexOf(typeKey);
  if (index < 0) return;
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= order.length) return;
  [order[index], order[targetIndex]] = [order[targetIndex], order[index]];
  setTripGroupOrder(_selectedTripId, order);
  renderTripDetail();
}

function toggleTripExpenseGroupSort(groupType, field) {
  if (!_selectedTripId) return;
  const typeKey = tripGroupTypeKey(groupType);
  const sorts = getTripGroupSorts(_selectedTripId);
  const current = sorts[typeKey] || { field: 'date', dir: 'asc' };
  const next = current.field === field
    ? { field, dir: current.dir === 'asc' ? 'desc' : 'asc' }
    : { field, dir: field === 'date' || field === 'details' || field === 'notes' ? 'asc' : 'desc' };
  sorts[typeKey] = next;
  setTripGroupSorts(_selectedTripId, sorts);
  renderTripDetail();
}

function getTripExpenseGroupSort(tripId, groupType) {
  const typeKey = tripGroupTypeKey(groupType);
  const sorts = getTripGroupSorts(tripId);
  return sorts[typeKey] || { field: 'date', dir: 'asc' };
}

function compareTripGroupItems(a, b, field, dir) {
  const multiplier = dir === 'asc' ? 1 : -1;
  const textCompare = (left, right) => String(left || '').localeCompare(String(right || ''), undefined, { sensitivity: 'base' }) * multiplier;
  const numCompare = (left, right) => ((Number(left || 0) - Number(right || 0)) || 0) * multiplier;
  const dateValue = (value) => {
    const normalized = normalizeInputDate(value);
    const time = normalized ? new Date(normalized).getTime() : 0;
    return Number.isFinite(time) ? time : 0;
  };
  const timeValue = (item) => {
    const raw = item?.updated_at || item?.created_at || '';
    const time = raw ? new Date(raw).getTime() : 0;
    return Number.isFinite(time) ? time : 0;
  };
  if (field === 'date') {
    const dateDiff = (dateValue(a.expense_date) - dateValue(b.expense_date)) * multiplier;
    if (dateDiff) return dateDiff;
    const tsDiff = (timeValue(a) - timeValue(b)) * multiplier;
    if (tsDiff) return tsDiff;
    const idDiff = ((Number(a?.id || 0) - Number(b?.id || 0)) || 0) * multiplier;
    if (idDiff) return idDiff;
    return textCompare(a.details, b.details);
  }
  if (field === 'details') return textCompare(a.details, b.details) || numCompare(a.amount, b.amount);
  if (field === 'qty') return numCompare(a.quantity, b.quantity) || textCompare(a.details, b.details);
  if (field === 'price') return numCompare(a.unit_price, b.unit_price) || textCompare(a.details, b.details);
  if (field === 'total') return numCompare(a.amount, b.amount) || textCompare(a.details, b.details);
  if (field === 'notes') return textCompare(a.notes, b.notes) || textCompare(a.details, b.details);
  return 0;
}

function fmtTripExpenseDateTime(expenseDate, timestamp) {
  const dateLabel = expenseDate ? fmtDate(expenseDate) : '-';
  if (!timestamp) return dateLabel;
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return dateLabel;
  const timeLabel = parsed.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${dateLabel}<div style="font-size:11px;color:var(--t3);margin-top:2px">${escHtml(timeLabel)}</div>`;
}

function sortTripGroupItems(items = [], sortState = { field: 'date', dir: 'asc' }) {
  return [...(items || [])].sort((a, b) => compareTripGroupItems(a, b, sortState.field, sortState.dir));
}

function tripGroupSortHeader(groupType, activeSort, field, label, className = '') {
  const isActive = activeSort.field === field;
  const arrow = isActive ? (activeSort.dir === 'asc' ? ' ↑' : ' ↓') : '';
  return `<th class="${className}" style="cursor:pointer;user-select:none" onclick='toggleTripExpenseGroupSort(${JSON.stringify(String(groupType || ''))}, "${field}")'>${label}${arrow}</th>`;
}

function tripStatusLabel(status) {
  const value = String(status || '').toLowerCase();
  const found = TRIP_STATUS_OPTIONS.find((option) => option.value === value);
  return found ? found.label : (status || 'Upcoming');
}

function tripStatusBadge(status) {
  const value = String(status || '').toLowerCase();
  const colors = {
    pending: ['#FFF6DB', '#8A6100'],
    upcoming: ['#E8F1FF', '#2E63D2'],
    ongoing: ['#E6F8EF', '#177245'],
    completed: ['#EAF7F0', '#1C7A4C'],
    cancelled: ['#FDEBEC', '#C33A3A'],
  };
  const [bg, color] = colors[value] || ['var(--bg2)', 'var(--t2)'];
  return `<span style="display:inline-flex;align-items:center;padding:4px 10px;border-radius:999px;background:${bg};color:${color};font-size:11px;font-weight:700">${tripStatusLabel(value)}</span>`;
}

function tripMembersPreview(members = [], maxVisible = 2) {
  const names = (members || []).map((member) => member.member_name || member).filter(Boolean);
  if (!names.length) return '';
  if (names.length <= maxVisible) return names.join(', ');
  return `${names.slice(0, maxVisible).join(', ')} +${names.length - maxVisible} more`;
}

function tripMemberOptions(rows = []) {
  const names = [...new Set((rows || [])
    .flatMap((trip) => [...(trip.members || []), ...(trip.member_share_totals || [])].map((member) => String(member?.member_name || member?.name || '').trim()))
    .filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  return names;
}

function tripNonSettlementTotal(trip) {
  if (Array.isArray(trip?.expenses)) {
    return Math.round(trip.expenses
      .filter((expense) => !isTripSettlementExpense(expense))
      .reduce((sum, expense) => sum + Number(expense?.amount || 0), 0) * 100) / 100;
  }
  return Number(trip?.total_expenditure || 0);
}

function tripDisplayAmount(trip, selectedMember = 'all') {
  if (!trip || selectedMember === 'all') return tripNonSettlementTotal(trip);
  const match = (trip.member_share_totals || []).find((member) => String(member?.member_name || '').trim().toLowerCase() === String(selectedMember || '').trim().toLowerCase());
  return Number(match?.share_total || 0);
}

function tripParseMembersInput(value) {
  return [...new Set(String(value || '')
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean))];
}

function tripOptionsHtml(options = [], selected = '', includeAll = false, allLabel = 'All') {
  const list = [];
  if (includeAll) list.push(`<option value="all">${allLabel}</option>`);
  for (const option of options) {
    const value = typeof option === 'string' ? option : option.value;
    const label = typeof option === 'string' ? option : option.label;
    list.push(`<option value="${escHtml(value)}" ${String(selected) === String(value) ? 'selected' : ''}>${escHtml(label)}</option>`);
  }
  return list.join('');
}

function tripFilteredRows(ignoreStatus = false) {
  return (_trips || []).filter((trip) => {
    if (tripsFilters.member !== 'all') {
      const desired = String(tripsFilters.member || '').trim().toLowerCase();
      const members = [
        ...(trip.member_share_totals || []).map((member) => String(member?.member_name || '').trim()),
        ...(trip.members || []).map((member) => String(member?.member_name || member || '').trim()),
      ]
        .filter(Boolean)
        .map((name) => name.toLowerCase());
      if (!members.some((name) => name === desired)) return false;
    }
    if (!ignoreStatus && tripsFilters.status !== 'all' && ownTripStatus(trip) !== tripsFilters.status) return false;
    if (tripsFilters.packing === 'missing' && trip.packing_summary?.item_count > 0) return false;
    if (tripsFilters.packing === 'incomplete' && (!trip.packing_summary?.total_checks || !trip.packing_summary.remaining)) return false;
    if (tripsFilters.packing === 'complete' && (!trip.packing_summary?.total_checks || trip.packing_summary.remaining > 0)) return false;
    if (tripsFilters.category !== 'all' && String(trip.category || '').toLowerCase() !== String(tripsFilters.category).toLowerCase()) return false;
    if (tripsFilters.transport !== 'all' && String(trip.transport_mode || '').toLowerCase() !== String(tripsFilters.transport).toLowerCase()) return false;
    if (tripsFilters.search) {
      const haystack = [
        trip.destination,
        trip.category,
        trip.transport_mode,
        tripMembersPreview(trip.members),
      ].join(' ').toLowerCase();
      if (!haystack.includes(String(tripsFilters.search).trim().toLowerCase())) return false;
    }
    return true;
  });
}

function tripCardTone(status, index = 0) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'completed') return 'amber';
  if (normalized === 'upcoming' || normalized === 'ongoing' || normalized === 'pending') return 'blue';
  return ['green', 'blue', 'amber', 'violet'][index % 4];
}

function tripTransportIcon(icon) {
  const glyphs = {
    plane: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 16l20-4-20-4 5 4-1 4 4-2 12 2-12 2-4-2 1 4z"/></svg>',
    train: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="3" width="12" height="13" rx="2"/><path d="M8 7h8M9 20l3-3 3 3M8 16h.01M16 16h.01"/></svg>',
    bus: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="12" rx="2"/><path d="M8 16v2M16 16v2M7 19h10M7 8h10"/></svg>',
    bike: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-8h4l4 8M10 9l2 8M12 9l-2-3"/></svg>',
    car: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16l1.5-5h11L19 16"/><path d="M4 16h16v3H4z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/></svg>',
    ship: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-8 7 8H5z"/><path d="M4 17c2 2 4 2 6 0 2 2 4 2 6 0 2 2 4 2 4 2"/><path d="M12 7V4"/></svg>',
    family: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="2.5"/><circle cx="16" cy="9" r="2"/><path d="M5.5 18a3.5 3.5 0 0 1 7 0M13 18a3 3 0 0 1 6 0"/></svg>',
    office: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M7 20V6h10v14"/><path d="M10 10h4M10 13h4"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s6-5.4 6-11a6 6 0 1 0-12 0c0 5.6 6 11 6 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  };
  return glyphs[icon] || glyphs.pin;
}

function tripRowIconGlyph(trip) {
  const transport = String(trip?.transport_mode || '').toLowerCase();
  const category = String(trip?.category || '').toLowerCase();
  if (transport.includes('flight') || transport.includes('plane') || transport.includes('air')) return tripTransportIcon('plane');
  if (transport.includes('train') || transport.includes('rail') || transport.includes('metro')) return tripTransportIcon('train');
  if (transport.includes('bus') || transport.includes('coach')) return tripTransportIcon('bus');
  if (transport.includes('bike') || transport.includes('cycle') || transport.includes('scooter') || transport.includes('motorcycle')) return tripTransportIcon('bike');
  if (transport.includes('car') || transport.includes('cab') || transport.includes('taxi') || transport.includes('auto')) return tripTransportIcon('car');
  if (transport.includes('ship') || transport.includes('boat') || transport.includes('cruise') || transport.includes('ferry')) return tripTransportIcon('ship');
  if (category.includes('family')) return tripTransportIcon('family');
  if (category.includes('office') || category.includes('work') || category.includes('business')) return tripTransportIcon('office');
  return tripTransportIcon('pin');
}

function tripCategoryChip(category) {
  const value = String(category || '').trim();
  if (!value) return '';
  const normalized = value.toLowerCase();
  const palette = normalized.includes('family')
    ? ['#FFF1CF', '#D48A00']
    : normalized.includes('office')
      ? ['#E7F0FF', '#2E63D2']
      : ['#E8F4EC', '#2D8A62'];
  return `<span class="trip-ledger-inline-chip" style="background:${palette[0]};color:${palette[1]}">${escHtml(value.replace(/\btrip\b/i, '').trim() || value)}</span>`;
}

function tripMemberInitials(members = [], maxVisible = 3) {
  const list = (members || []).map((member) => {
    const name = String(member?.member_name || member || '').trim();
    if (!name) return null;
    const parts = name.split(/\s+/).filter(Boolean);
    const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || name.slice(0, 1).toUpperCase();
    return { name, initials };
  }).filter(Boolean);
  const visible = list.slice(0, maxVisible);
  const extra = Math.max(0, list.length - visible.length);
  return `
    <div class="trip-ledger-avatar-stack">
      ${visible.map((item) => `<span class="trip-ledger-avatar" title="${escHtml(item.name)}">${escHtml(item.initials)}</span>`).join('')}
      ${extra ? `<span class="trip-ledger-avatar trip-ledger-avatar-more">+${extra}</span>` : ''}
    </div>`;
}

let _tripRowMenuTripId = null;

function tripFindListItem(tripId) {
  return (_tripsFiltered || _trips || []).find((trip) => String(trip?.id) === String(tripId)) || null;
}

function tripRowMenuItems(trip) {
  return ownTripRowMenuItems(trip);
}

function tripRowMenuDocumentClick(event) {
  const menu = document.getElementById('tripRowFloatingMenu');
  if (menu?.contains(event.target)) return;
  if (event.target?.closest?.('.trip-ledger-more-btn')) return;
  closeTripRowMenu();
}

function closeTripRowMenu() {
  const menu = document.getElementById('tripRowFloatingMenu');
  if (menu) menu.remove();
  _tripRowMenuTripId = null;
  document.removeEventListener('click', tripRowMenuDocumentClick, true);
  document.removeEventListener('keydown', ownTripMenuKeydown);
  document.querySelectorAll('.own-more[aria-expanded="true"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
  window.removeEventListener('resize', closeTripRowMenu);
  window.removeEventListener('scroll', closeTripRowMenu, true);
}

function toggleTripRowMenu(event, tripId) {
  event?.preventDefault?.();
  event?.stopPropagation?.();
  const trigger = event?.currentTarget || event?.target?.closest?.('.trip-ledger-more-btn');
  if (!trigger) return;
  if (String(_tripRowMenuTripId) === String(tripId)) {
    closeTripRowMenu();
    return;
  }
  closeTripRowMenu();
  const trip = tripFindListItem(tripId);
  if (!trip) return;
  const menu = document.createElement('div');
  menu.id = 'tripRowFloatingMenu';
  menu.className = 'trip-ledger-menu-list trip-ledger-floating-menu own-list-menu';
  menu.setAttribute('role', 'menu');
  trigger.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', ownTripMenuKeydown);
  menu.innerHTML = tripRowMenuItems(trip);
  document.body.appendChild(menu);
  const rect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let left = rect.left;
  if (left + menuRect.width > window.innerWidth - 12) left = window.innerWidth - menuRect.width - 12;
  left = Math.max(12, left);
  let top = rect.bottom + 6;
  if (top + menuRect.height > window.innerHeight - 12) top = Math.max(12, rect.top - menuRect.height - 6);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  _tripRowMenuTripId = tripId;
  window.setTimeout(() => {
    document.addEventListener('click', tripRowMenuDocumentClick, true);
  }, 0);
  window.addEventListener('resize', closeTripRowMenu);
  window.addEventListener('scroll', closeTripRowMenu, true);
}

function tripRowActionMenu(trip) {
  return `
    <div class="trip-ledger-row-actions">
      <button type="button" class="trip-ledger-open-btn" onclick="openTripDetail(${trip.id})"><span>&#128194;</span> Open</button>
      <button type="button" class="trip-ledger-more-btn" aria-label="Trip actions" onclick="toggleTripRowMenu(event, ${trip.id})">&#8942;</button>
    </div>`;
}

async function loadTrips() {
  try {
    const data = await api('/api/trips');
    if (!Array.isArray(data?.trips)) throw new Error(data?.error || 'Invalid trip list response');
    _trips = data.trips;
    _selectedTripId = null;
    _tripDetail = null;
    ownTripsLoadError = '';
    renderTripList();
  } catch (error) {
    showOwnTripsLoadFailure(error.message);
  }
}

function setTripsFilter(key, value) {
  tripsFilters[key] = value;
  tripsPage = 1;
  renderTripList();
}

function renderTripList() {
  renderOwnTripsListing();
}

function handleTripRowAction(tripId, action, el) {
  if (el && typeof el.removeAttribute === 'function') el.removeAttribute('open');
  if (!action) return;
  if (action === 'view') openTripDetail(tripId);
  else if (action === 'share') showTripShareModal(tripId);
  else if (action === 'itinerary') showTripItineraryModal(null, tripId);
  else if (action === 'pdf') downloadTripPdfById(tripId);
  else if (action === 'settle') showTripSettlementModal(tripId);
  else if (action === 'edit') showTripModal(tripId);
  else if (action === 'delete') tripDelete(tripId);
}

async function openTripDetail(tripId) {
  _selectedTripId = tripId;
  const data = await api(`/api/trips/${tripId}`);
  if (!data?.trip) {
    toast('Trip not found', 'error');
    return;
  }
  data.trip.checklist = await api(`/api/trips/${tripId}/checklist`);
  data.trip.packing_summary = tripPackingSummary(data.trip.checklist);
  if (String(_selectedTripId) !== String(tripId)) return;
  _tripDetail = data.trip;
  const detailMembers = Array.isArray(_tripDetail.members) ? _tripDetail.members : [];
  _tripExpSel = new Set(detailMembers.map((member) => _memberKey(member)));
  const linkedMember = !_tripDetail.isOwner
    ? detailMembers.find((member) => String(member?.linked_user_id || '') === String(_currentUserId || ''))
    : null;
  _tripExpPaidBy = linkedMember ? _memberKey(linkedMember) : 'self';
  _tripExpIsSettlement = false;
  _tripExpMode = 'equal';
  _tripExpValues = {};
  _tripExpEditId = null;
  syncTripListRowFromDetail(_tripDetail);
  renderTripDetail();
  return _tripDetail;
}

function syncTripListRowFromDetail(trip) {
  if (!trip?.id || !Array.isArray(_trips)) return;
  const members = Array.isArray(trip.members) ? trip.members : [];
  const memberShareTotals = buildTripMemberShareTotals(trip);
  _trips = _trips.map((row) => {
    if (String(row?.id) !== String(trip.id)) return row;
    const spendingExpenses = Array.isArray(trip.expenses)
      ? trip.expenses.filter((expense) => !isTripSettlementExpense(expense))
      : null;
    return {
      ...row,
      ...trip,
      name: trip.name || row.name,
      destination: trip.destination || trip.name || row.destination || row.name,
      total_expenditure: spendingExpenses
        ? Math.round(spendingExpenses.reduce((sum, expense) => sum + Number(expense?.amount || 0), 0) * 100) / 100
        : Number(trip.total_expenditure ?? trip.grand_total ?? row.total_expenditure ?? 0),
      grand_total: Number(trip.grand_total ?? trip.total_expenditure ?? row.grand_total ?? 0),
      expense_count: spendingExpenses ? spendingExpenses.length : Number(trip.expense_count ?? row.expense_count ?? 0),
      members,
      itinerary_items: Array.isArray(trip.itinerary_items) ? trip.itinerary_items : [],
      member_share_totals: memberShareTotals,
    };
  });
}

function fmtTripItineraryTimeRange(item) {
  const start = item?.start_time ? String(item.start_time).slice(0, 5) : '';
  const end = item?.end_time ? String(item.end_time).slice(0, 5) : '';
  if (start && end) return `${start} - ${end}`;
  return start || end || 'Any time';
}

function tripStartsInLabel(startDate) {
  const raw = normalizeInputDate(startDate);
  if (!raw) return '';
  const today = normalizeInputDate(todayStr());
  const start = new Date(`${raw}T00:00:00`);
  const current = new Date(`${today}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(current.getTime())) return '';
  const diff = Math.round((start.getTime() - current.getTime()) / 86400000);
  if (diff < 0) return '';
  if (diff <= 0) return 'Starts today';
  return diff === 1 ? 'Starts in 1 day' : `Starts in ${diff} days`;
}

function canEditTripExpensesByStatus(status) {
  const normalized = String(status || '').trim().toLowerCase();
  return normalized !== 'completed' && normalized !== 'cancelled';
}

function toggleTripItineraryCollapse() {
  _tripItineraryCollapsed = !_tripItineraryCollapsed;
  renderTripDetail();
}

function tripExpenseDisplayMoney(expense) {
  return tripExpenseMoney(expense, _currentUser?.currency_code || 'INR', _currentUser?.locale_code || 'en-IN');
}
function tripExpenseAmountHtml(expense) {
  return `<div>${escHtml(fmtCur(expense.amount || 0))}</div>`;
}
function renderTripDetail() {
  if (_tripDetail) renderOwnTripDetail(_tripDetail);
}

async function downloadTripPdfById(tripId) {
  const previousTripId = _selectedTripId;
  const previousTripDetail = _tripDetail;
  try {
    const data = await api(`/api/trips/${tripId}`);
    if (!data?.trip) {
      toast(data?.error || 'Trip not found', 'error');
      return;
    }
    _tripDetail = data.trip;
    downloadTripDetailPdf();
  } finally {
    _selectedTripId = previousTripId;
    _tripDetail = previousTripDetail;
  }
}

function parseJsonSafe(value, fallback = null) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch (_err) {
    return fallback;
  }
}

function tripDefaultShareExpiry() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function tripSharePermissionPill(permission, active, onclick, disabled = false) {
  const styles = active
    ? 'background:var(--em);color:#fff;border-color:var(--em)'
    : 'background:#fff;color:var(--t2);border-color:var(--br)';
  return `<button
    type="button"
    class="chip"
    ${disabled ? 'disabled' : ''}
    onclick="${disabled ? '' : onclick}"
    style="font-size:11px;padding:7px 10px;border:1px solid;${styles}${disabled ? ';opacity:.55;cursor:not-allowed' : ''}"
  >${permission === 'edit' ? 'Can Edit' : 'View Only'}</button>`;
}

function tripChecklistShareControls(user, tripId) {
  const trip = _tripDetail && String(_tripDetail.id) === String(tripId) ? _tripDetail : _trips.find(t => String(t.id) === String(tripId));
  const members = tripChecklistMemberOptions(trip || {}).filter(m => !m.user_id || m.user_id === Number(user.linked_user_id || user.id));
  const uid = Number(user.linked_user_id || user.id);
  const selected = user.checklist_member_key || matchTripChecklistMember(user, members);
  return `<div style="margin-top:10px;padding:10px;background:#f2f7f4;border-radius:9px">
    <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600"><input type="checkbox" id="tripChecklistAllow_${uid}" ${user.checklist_can_check ? 'checked' : ''}> Can check their own checklist</label>
    <label class="fl" style="margin-top:8px;font-size:11px">Trip member<select class="fi" id="tripChecklistMember_${uid}" style="font-size:12px"><option value="">Not a trip member</option>${members.map(m => `<option value="${escHtml(m.key)}" ${m.key === selected ? 'selected' : ''}>${escHtml(m.name)}</option>`).join('')}</select></label>
    <div style="font-size:10px;color:var(--t3);margin-top:5px">Name match suggested. Confirm the member before enabling. Applies only to their checklist.</div>
  </div>`;
}
function tripDirectSharedUsersHtml(sharedUsers = [], tripId) {
  if (!sharedUsers.length) {
    return '<div style="font-size:12px;color:var(--t3);padding:8px 0">This trip is not shared with any app users yet.</div>';
  }
  return sharedUsers.map((user) => `
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:12px;border:1px solid var(--br);border-radius:12px;background:linear-gradient(180deg,#fff 0%,#f7faf8 100%);margin-bottom:8px">
      <div style="min-width:0;flex:1">
        <div style="font-size:14px;font-weight:700;color:var(--text)">${escHtml(user.display_name || user.member_name || 'User')}</div>
        <div style="font-size:12px;color:var(--t3);margin-top:3px">@${escHtml(user.username || 'unknown')} · ${escHtml(user.permission === 'edit' ? 'Can edit' : 'View only')}</div>
        ${tripChecklistShareControls(user, tripId)}
        <button class="btn btn-s btn-sm" style="margin-top:8px" onclick="tripShareWithUser(${Number(tripId)}, ${Number(user.linked_user_id)}, '${user.permission === 'edit' ? 'edit' : 'view'}')">Save checklist access</button>
      </div>
      <button class="btn btn-s btn-sm" style="color:var(--red);border-color:#f0c7c7;background:#fff6f6" onclick="tripUnshareUser(${Number(tripId)}, ${Number(user.id)})">Unshare</button>
    </div>
  `).join('');
}

let _tripShareUserSearchTimer = null;
function tripShareSearchUsers(tripId) {
  clearTimeout(_tripShareUserSearchTimer);
  _tripShareUserSearchTimer = setTimeout(async () => {
    const q = document.getElementById('tripShareUserQ')?.value.trim() || '';
    const box = document.getElementById('tripShareUserResults');
    if (!box) return;
    if (q.length < 2) {
      box.innerHTML = '';
      return;
    }
    const currentTrip = (_tripDetail && String(_tripDetail.id) === String(tripId))
      ? _tripDetail
      : (_trips.find((row) => String(row.id) === String(tripId)) || null);
    const sharedIds = new Set((currentTrip?.shared_users || []).map((item) => Number(item?.linked_user_id || 0)).filter((id) => id > 0));
    sharedIds.add(Number(_currentUserId || 0));
    const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
    const users = (data?.users || []).filter((user) => !sharedIds.has(Number(user?.id || 0)));
    box.innerHTML = users.length
      ? users.map((user) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--br);border-radius:10px;background:#fff;margin-bottom:6px">
          <div style="min-width:0;flex:1">
            <div style="font-size:13px;font-weight:700">${escHtml(user.display_name || user.username || 'User')}</div>
            <div style="font-size:11px;color:var(--t3)">@${escHtml(user.username || 'unknown')}</div>
            ${tripChecklistShareControls(user, tripId)}
          </div>
          <button class="btn btn-p btn-sm" onclick="tripShareWithUser(${Number(tripId)}, ${Number(user.id)})">Share</button>
        </div>
      `).join('')
      : '<div style="font-size:12px;color:var(--t3);padding:8px 0">No matching app users found.</div>';
  }, 280);
}

async function showTripShareModal(tripId = null) {
  const targetId = tripId || _selectedTripId;
  if (!targetId) {
    toast('Open a trip first', 'warning');
    return;
  }
  const trip = (_tripDetail && String(_tripDetail.id) === String(targetId))
    ? _tripDetail
    : (_trips.find((row) => String(row.id) === String(targetId)) || null);
  const [linksData, directShareData] = await Promise.all([
    api('/api/shares'),
    trip?.isOwner ? api(`/api/trips/${targetId}/shared-users`) : Promise.resolve({ shared_users: trip?.shared_users || [] }),
  ]);
  const links = (linksData?.links || []).filter((link) => {
    const filters = parseJsonSafe(link.filters, {});
    return String(link.link_type || '').toLowerCase() === 'trip_detail' && String(filters?.trip_id || '') === String(targetId);
  });
  const sharedUsers = Array.isArray(directShareData?.shared_users) ? directShareData.shared_users : (trip?.shared_users || []);
  if (trip) trip.shared_users = sharedUsers;
  if (_tripDetail && String(_tripDetail.id) === String(targetId)) _tripDetail.shared_users = sharedUsers;
  const selectedPermission = 'view';
  const rowsHtml = links.length
    ? links.map((link) => {
        const url = `${location.origin}/s/${link.token}`;
        return `<div style="padding:10px 12px;border:1px solid var(--br);border-radius:10px;background:var(--bg2);margin-bottom:8px">
          <div style="word-break:break-all;color:var(--em);font-size:12px;margin-bottom:6px">${escHtml(url)}</div>
          <div style="font-size:11px;color:var(--t3);margin-bottom:8px">Expires: ${link.expires_at ? escHtml(String(link.expires_at)) : 'No expiry'} &nbsp;&middot;&nbsp; Views: ${Number(link.view_count || 0)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-g btn-sm" onclick="navigator.clipboard.writeText('${url}').then(()=>toast('Copied!','success'))">Copy Link</button>
            <button class="btn btn-s btn-sm" onclick="deleteTripShareLink(${Number(link.id)}, ${Number(targetId)})">Delete</button>
          </div>
        </div>`;
      }).join('')
    : '<div style="font-size:12px;color:var(--t3);padding:8px 0">No trip share links yet.</div>';
  const directShareIntro = trip?.isOwner
    ? `
      <div class="card" style="padding:14px 16px;margin-bottom:14px">
        <div style="font-size:13px;font-weight:700;margin-bottom:6px">Share With App User</div>
        <div style="font-size:12px;color:var(--t2);margin-bottom:10px">Give someone direct access to the full trip inside their own Trips page.</div>
        <label class="fl full" style="margin:0 0 10px">Search app users
          <input class="fi" id="tripShareUserQ" placeholder="Type name or username..." oninput="tripShareSearchUsers(${Number(targetId)})">
        </label>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <span style="font-size:12px;color:var(--t2)">Permission:</span>
          <button id="tripSharePermView" type="button" class="chip active" style="font-size:11px;padding:7px 10px;border:1px solid var(--em);background:var(--em);color:#fff" onclick="document.getElementById('tripSharePermission').value='view';this.style.background='var(--em)';this.style.color='#fff';this.style.borderColor='var(--em)';document.getElementById('tripSharePermEdit').style.background='#fff';document.getElementById('tripSharePermEdit').style.color='var(--t2)';document.getElementById('tripSharePermEdit').style.borderColor='var(--br)'">View Only</button>
          <button id="tripSharePermEdit" type="button" class="chip" style="font-size:11px;padding:7px 10px;border:1px solid var(--br);background:#fff;color:var(--t2)" onclick="document.getElementById('tripSharePermission').value='edit';this.style.background='var(--em)';this.style.color='#fff';this.style.borderColor='var(--em)';document.getElementById('tripSharePermView').style.background='#fff';document.getElementById('tripSharePermView').style.color='var(--t2)';document.getElementById('tripSharePermView').style.borderColor='var(--br)'">Can Edit</button>
        </div>
        <input type="hidden" id="tripSharePermission" value="${selectedPermission}">
        <div id="tripShareUserResults"></div>
      </div>
      <div style="font-size:13px;font-weight:700;margin-bottom:8px">Shared App Users</div>
      <div id="tripDirectSharedUsersList" style="margin-bottom:16px">${tripDirectSharedUsersHtml(sharedUsers, targetId)}</div>
    `
    : `
      <div class="card" style="padding:14px 16px;margin-bottom:14px;background:linear-gradient(180deg,#fbfefc 0%,#f3f9f6 100%)">
        <div style="font-size:13px;font-weight:700;margin-bottom:6px">Shared Access</div>
        <div style="font-size:12px;color:var(--t2)">This trip was shared with you by <b>${escHtml(trip?.owner_name || 'the owner')}</b> with <b>${escHtml(trip?.userPermission === 'edit' ? 'edit' : 'view')}</b> access.</div>
      </div>
    `;
  openModal(`Share Trip`, `
    <div style="font-size:13px;color:var(--t2);margin-bottom:12px">Manage sharing for <b>${escHtml(trip?.destination || trip?.name || 'this trip')}</b>.</div>
    ${directShareIntro}
    <div class="card" style="padding:14px 16px;margin-bottom:14px">
      <div style="font-size:13px;font-weight:700;margin-bottom:6px">Create Public Link</div>
      <div style="font-size:12px;color:var(--t2);margin-bottom:10px">Anyone with this GUID link can open a read-only trip view until the expiry date.</div>
      <div class="fg">
        <label class="fl">Expiry Date
          <input class="fi" type="date" id="tripShareExpiry" value="${tripDefaultShareExpiry()}">
        </label>
      </div>
      <div class="fa" style="margin-top:14px">
        <button class="btn btn-p" onclick="createTripShareLink(${Number(targetId)})">Create Link</button>
        <button class="btn btn-g" onclick="closeModal()">Close</button>
      </div>
    </div>
    <div style="font-size:13px;font-weight:700;margin-bottom:8px">Existing Links</div>
    <div id="tripShareLinksList">${rowsHtml}</div>
  `);
}

async function tripShareWithUser(tripId, linkedUserId, existingPermission = '') {
  const permission = existingPermission || document.getElementById('tripSharePermission')?.value || 'view';
  const checklist_can_check = !!document.getElementById(`tripChecklistAllow_${linkedUserId}`)?.checked;
  const checklist_member_key = document.getElementById(`tripChecklistMember_${linkedUserId}`)?.value || null;
  if (checklist_can_check && !checklist_member_key) { toast('Choose their trip member to allow checklist updates', 'warning'); return; }
  const result = await api(`/api/trips/${tripId}/shared-users`, {
    method: 'POST',
    body: { linked_user_id: Number(linkedUserId), permission, checklist_can_check, checklist_member_key },
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Trip shared with app user', 'success');
  await openTripDetail(tripId);
  await showTripShareModal(tripId);
}

async function tripUnshareUser(tripId, shareId) {
  if (!await confirmDialog('Remove this shared trip access?')) return;
  const result = await api(`/api/trips/${tripId}/shared-users/${shareId}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Shared trip access removed', 'success');
  await openTripDetail(tripId);
  await showTripShareModal(tripId);
}

async function createTripShareLink(tripId) {
  const expiresAt = document.getElementById('tripShareExpiry')?.value || null;
  const result = await api('/api/shares', {
    method: 'POST',
    body: {
      link_type: 'trip_detail',
      filters: { trip_id: Number(tripId) },
      expires_at: expiresAt || null,
    },
  });
  if (!result?.token) {
    toast(result?.error || 'Failed to create trip share link', 'error');
    return;
  }
  toast('Trip share link created', 'success');
  await showTripShareModal(tripId);
}

async function deleteTripShareLink(linkId, tripId) {
  if (!await confirmDialog('Delete this trip share link?')) return;
  const result = await api(`/api/shares/${linkId}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Trip share link deleted', 'success');
  await showTripShareModal(tripId);
}

let _tripModalExistingMembers = [];
async function showTripModal(tripId = null, duplicate = false) {
  let trip = null;
  if (tripId) {
    if (_tripDetail && String(_tripDetail.id) === String(tripId)) {
      trip = _tripDetail;
    } else {
      const result = await api(`/api/trips/${tripId}`);
      if (!result?.trip) {
        toast(result?.error || 'Could not load trip details', 'error');
        return;
      }
      trip = result.trip;
    }
  }
  if (duplicate && trip) trip = { ...trip, id: null, destination: `${trip.destination || trip.name || 'Trip'} (copy)`, status: 'upcoming' };
  const startDateValue = trip?.start_date ? normalizeInputDate(trip.start_date) : todayStr();
  const endDateValue = trip?.end_date ? normalizeInputDate(trip.end_date) : '';
  const memberValue = trip?.members?.map((member) => member.member_name).join('\n') || '';
  _tripModalExistingMembers = trip?.members || [];
  openModal(duplicate ? 'Duplicate Trip' : trip ? 'Edit Trip' : 'Add Trip', `
    ${duplicate ? '<p style="font-size:12px;color:var(--t2);margin-bottom:16px">Create a new trip with these details and members. Expenses and packing lists start fresh.</p>' : ''}
    <div class="fg">
      <label class="fl full">Destination *
        <input class="fi" id="tripDestination" placeholder="Manali, Shimla, Thailand..." value="${escHtml(trip?.destination || trip?.name || '')}">
      </label>
      <label class="fl">Start Date *
        <input class="fi" type="date" id="tripStartDate" value="${escHtml(startDateValue)}">
      </label>
      <label class="fl">End Date
        <input class="fi" type="date" id="tripEndDate" value="${escHtml(endDateValue)}">
      </label>
      <label class="fl">Status
        <select class="fi" id="tripStatus">${tripOptionsHtml(TRIP_STATUS_OPTIONS, trip?.status || 'upcoming')}</select>
      </label>
      <label class="fl">Category
        <input class="fi" id="tripCategory" list="tripCategoryList" placeholder="Office Trip, Personal Trip..." value="${escHtml(trip?.category || '')}">
        <datalist id="tripCategoryList">${tripOptionsHtml(TRIP_CATEGORY_OPTIONS)}</datalist>
      </label>
      <label class="fl">Transport Mode
        <input class="fi" id="tripTransportMode" list="tripTransportList" placeholder="Car, Flight, Train..." value="${escHtml(trip?.transport_mode || '')}">
        <datalist id="tripTransportList">${tripOptionsHtml(TRIP_TRANSPORT_OPTIONS)}</datalist>
      </label>
      <label class="fl">Total Distance
        <input class="fi" id="tripDistance" type="number" min="0" step="0.01" placeholder="800" value="${trip?.total_distance ?? ''}">
      </label>
      <label class="fl full" style="display:flex;align-items:center;gap:8px">
        <input type="checkbox" id="tripShowPaymentMode" ${trip?.show_payment_mode !== false ? 'checked' : ''}>
        Show payment mode on expenses
      </label>
      <label class="fl full">Members
        <textarea class="fi" id="tripMembers" rows="4" placeholder="One name per line or comma separated">${escHtml(memberValue)}</textarea>
      </label>
      <label class="fl full">Notes
        <textarea class="fi" id="tripNotes" rows="3" placeholder="Any useful details">${escHtml(trip?.notes || '')}</textarea>
      </label>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveTripModal(${trip?.id || 'null'})">${trip?.id ? 'Save Changes' : 'Create Trip'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

async function saveTripModal(tripId = null) {
  const wasDetailView = !!_tripDetail && !!tripId && String(_tripDetail.id) === String(tripId);
  const body = {
    destination: document.getElementById('tripDestination')?.value.trim(),
    start_date: document.getElementById('tripStartDate')?.value,
    end_date: document.getElementById('tripEndDate')?.value || null,
    status: document.getElementById('tripStatus')?.value || 'upcoming',
    category: document.getElementById('tripCategory')?.value.trim() || null,
    transport_mode: document.getElementById('tripTransportMode')?.value.trim() || null,
    total_distance: document.getElementById('tripDistance')?.value || null,
    show_payment_mode: document.getElementById('tripShowPaymentMode').checked,
    members: tripParseMembersInput(document.getElementById('tripMembers')?.value).map(name => {
      const existing = _tripModalExistingMembers.find(member => String(member.member_name).trim().toLowerCase() === name.toLowerCase());
      return existing ? { ...existing, member_name: name } : name;
    }),
    notes: document.getElementById('tripNotes')?.value.trim() || null,
  };
  if (!body.destination) {
    toast('Enter destination', 'warning');
    return;
  }
  if (!body.start_date) {
    toast('Select a start date', 'warning');
    return;
  }
  const result = await api(tripId ? `/api/trips/${tripId}` : '/api/trips', {
    method: tripId ? 'PUT' : 'POST',
    body,
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  closeModal();
  toast(tripId ? 'Trip updated' : 'Trip created', 'success');
  await loadTrips();
  if (tripId && wasDetailView) await openTripDetail(tripId);
}

async function showTripItineraryModal(itemId = null, tripId = null, selectedDate = null) {
  const targetTripId = tripId || _selectedTripId;
  if (!targetTripId) {
    toast('Open a trip first', 'warning');
    return;
  }
  if (!_tripDetail || String(_tripDetail.id) !== String(targetTripId)) {
    const result = await api(`/api/trips/${targetTripId}`);
    if (!result?.trip) {
      toast(result?.error || 'Could not load trip details', 'error');
      return;
    }
    _tripDetail = result.trip;
    syncTripListRowFromDetail(_tripDetail);
  }
  const item = itemId ? getTripItineraryItemById(itemId) : null;
  const defaultDate = normalizeInputDate(item?.itinerary_date || selectedDate || _tripDetail?.start_date || todayStr());
  openModal(item ? 'Edit Itinerary' : 'Add Itinerary', `
    <div class="fg">
      <label class="fl full">Activity / Title *
        <input class="fi" id="tripItineraryTitle" placeholder="Airport pickup, Check-in, Dinner..." value="${escHtml(item?.title || '')}">
      </label>
      <label class="fl">Date *
        <input class="fi" type="date" id="tripItineraryDate" value="${escHtml(defaultDate)}">
      </label>
      <label class="fl">Start Time
        <input class="fi" type="time" id="tripItineraryStartTime" value="${escHtml(item?.start_time || '')}">
      </label>
      <label class="fl">End Time
        <input class="fi" type="time" id="tripItineraryEndTime" value="${escHtml(item?.end_time || '')}">
      </label>
      <label class="fl full">Location
        <input class="fi" id="tripItineraryLocation" placeholder="Hotel, museum, airport, cafe..." value="${escHtml(item?.location || '')}">
      </label>
      <label class="fl full">Notes
        <textarea class="fi" id="tripItineraryNotes" rows="4" placeholder="Extra details, booking info, reminders...">${escHtml(item?.notes || '')}</textarea>
      </label>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveTripItinerary(${item?.id || 'null'}, ${Number(targetTripId)})">${item ? 'Save Changes' : 'Add Itinerary'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

function showTripItineraryMoveDate(fromDate) {
  if (!_tripDetail?.isOwner) return;
  const count = (_tripDetail.itinerary_items || []).filter(i => normalizeInputDate(i.itinerary_date) === fromDate).length;
  openModal('Change itinerary date', `<p style="font-size:13px;color:var(--t2);margin-bottom:16px">Move all <b>${count} entries</b> from <b>${escHtml(fmtDate(fromDate))}</b>. Times and details stay the same. Entries already on the new date will be kept.</p><label class="fl">New date<input class="fi" id="tripItineraryMoveTo" type="date" value="${escHtml(fromDate)}"></label><div class="fa" style="margin-top:18px"><button id="tripItineraryMoveSave" class="btn btn-p" onclick="moveTripItineraryDate('${escHtml(fromDate)}',${Number(_tripDetail.id)})">Move ${count} entries</button><button class="btn btn-g" onclick="closeModal()">Cancel</button></div>`);
}
async function moveTripItineraryDate(fromDate, tripId) {
  const toDate = document.getElementById('tripItineraryMoveTo')?.value;
  if (!toDate || toDate === fromDate) { toast('Choose a different date', 'warning'); return; }
  const button = document.getElementById('tripItineraryMoveSave');
  if (button) button.disabled = true;
  try {
    const result = await api(`/api/trips/${tripId}/itinerary/move-date`, { method: 'PUT', body: { from_date: fromDate, to_date: toDate } });
    if (!result?.success) { toast(result?.error || 'Could not move itinerary entries', 'error'); return; }
    closeModal();
    await openTripDetail(tripId);
    toast(`${result.count} itinerary entries moved`, 'success');
  } finally { if (button) button.disabled = false; }
}
async function saveTripItinerary(itemId = null, tripId = null) {
  const targetTripId = tripId || _selectedTripId;
  const body = {
    title: document.getElementById('tripItineraryTitle')?.value.trim(),
    itinerary_date: document.getElementById('tripItineraryDate')?.value,
    start_time: document.getElementById('tripItineraryStartTime')?.value || null,
    end_time: document.getElementById('tripItineraryEndTime')?.value || null,
    location: document.getElementById('tripItineraryLocation')?.value.trim() || null,
    notes: document.getElementById('tripItineraryNotes')?.value.trim() || null,
  };
  if (!body.title) {
    toast('Enter itinerary title', 'warning');
    return;
  }
  if (!body.itinerary_date) {
    toast('Select itinerary date', 'warning');
    return;
  }
  const result = await api(itemId ? `/api/trips/${targetTripId}/itinerary/${itemId}` : `/api/trips/${targetTripId}/itinerary`, {
    method: itemId ? 'PUT' : 'POST',
    body,
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  closeModal();
  toast(itemId ? 'Itinerary updated' : 'Itinerary added', 'success');
  await openTripDetail(targetTripId);
}

async function tripDeleteItinerary(itemId) {
  if (!_selectedTripId || !itemId) return;
  if (!await confirmDialog('Delete this itinerary item?')) return;
  const result = await api(`/api/trips/${_selectedTripId}/itinerary/${itemId}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Itinerary item deleted', 'success');
  await openTripDetail(_selectedTripId);
}

function _findTripExpenseById(expenseId) {
  return (_tripDetail?.expenses || []).find((expense) => String(expense.id) === String(expenseId)) || null;
}

function _resolveTripExpenseMemberUiKey(rawKey, rawName, members = []) {
  const byName = (members || []).find((member) => tripSettlementNameKey(member?.member_name || '') === tripSettlementNameKey(rawName || ''));
  if (byName) return String(_memberKey(byName));
  const byKey = (members || []).find((member) => {
    const fallbackKey = String(_memberKey(member));
    const uiKey = String(member?.id ?? fallbackKey);
    return String(rawKey || '') === uiKey || String(rawKey || '') === fallbackKey;
  });
  return byKey ? String(_memberKey(byKey)) : String(rawKey || '');
}

async function ensureTripCurrenciesLoaded(force = false) {
  if (_tripCurrencies && !force) return _tripCurrencies;
  const result = await api('/api/currencies');
  if (result?.error) {
    toast(result.error, 'error');
    _tripCurrencies = [];
    return _tripCurrencies;
  }
  _tripCurrencies = Array.isArray(result?.currencies) ? result.currencies : [];
  return _tripCurrencies;
}

function getTripCurrencyMeta(currencyCode) {
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const currencies = Array.isArray(_tripCurrencies) ? _tripCurrencies : [];
  return currencies.find((item) => String(item.currency_code || '').toUpperCase() === String(currencyCode || defaultCurrencyCode).toUpperCase())
    || currencies.find((item) => String(item.currency_code || '').toUpperCase() === defaultCurrencyCode.toUpperCase())
    || {
      currency_code: defaultCurrencyCode,
      conversion_rate_to_default: 1,
      rate_to_inr: defaultCurrencyCode === 'INR' ? 1 : null,
    };
}

function formatTripCurrencyHint(currencyCode) {
  return formatTripCurrencyHintWithRate(currencyCode, getTripExpenseEffectiveRate(currencyCode));
}

function formatTripCurrencyHintWithRate(currencyCode, rateOverride) {
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const rate = Number(rateOverride);
  if (!Number.isFinite(rate) || rate <= 0) return '';
  if (String(currencyCode || defaultCurrencyCode).toUpperCase() === defaultCurrencyCode.toUpperCase()) {
    return `Saved in ${defaultCurrencyCode}.`;
  }
  return `1 ${currencyCode} = ${String(rate.toFixed(6)).replace(/\.?0+$/, '')} ${defaultCurrencyCode}`;
}

let tripSavedConversion = null;
function getTripExpenseEffectiveRate(currencyCode) {
  if (tripSavedConversion) return tripSavedConversion.rate;
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const selectedCurrency = String(currencyCode || defaultCurrencyCode).toUpperCase();
  if (selectedCurrency === defaultCurrencyCode.toUpperCase()) return 1;
  const meta = getTripCurrencyMeta(selectedCurrency);
  return meta.currency_code === selectedCurrency ? Number(meta.conversion_rate_to_default) : 0;
}

function tripExpenseBankOptionsHtml(selectedValue = '') {
  return `<option value="">-- Do not deduct from bank --</option>${(_bankAccounts || []).map((account) => `<option value="${account.id}" ${String(selectedValue || '') === String(account.id) ? 'selected' : ''}>${escHtml(account.bank_name)}${account.account_name ? ` - ${escHtml(account.account_name)}` : ''}${account.is_default ? ' (Default)' : ''}</option>`).join('')}`;
}

function tripExpenseCardOptionsHtml(selectedValue = '') {
  return `<option value="">-- Select credit card --</option>${(_ccCards || []).map((card) => `<option value="${card.id}" data-disc="${Number(card.default_discount_pct || 0)}" ${String(selectedValue || '') === String(card.id) ? 'selected' : ''}>${escHtml(card.card_name)} (${escHtml(card.bank_name)} **${escHtml(card.last4)})</option>`).join('')}`;
}

function tripExpenseToggleLedgerFields() {
  const paymentMode = document.getElementById('tripExpensePaymentMode')?.value || 'none';
  const ledgerSection = document.getElementById('tripExpenseLedgerSection');
  const bankRow = document.getElementById('tripExpenseBankRow');
  const cardRow = document.getElementById('tripExpenseCardRow');
  if (ledgerSection) ledgerSection.style.display = _tripExpIsSettlement ? 'none' : '';
  if (bankRow) bankRow.style.display = !_tripExpIsSettlement && paymentMode === 'bank' ? '' : 'none';
  if (cardRow) cardRow.style.display = !_tripExpIsSettlement && paymentMode === 'card' ? '' : 'none';
}

function tripExpenseCardChanged() {
  const cardSelect = document.getElementById('tripExpenseCard');
  const discountInput = document.getElementById('tripExpenseCardDiscount');
  if (!cardSelect || !discountInput) return;
  const selectedOption = cardSelect.options[cardSelect.selectedIndex];
  if (!selectedOption) return;
  if (!discountInput.value && selectedOption.dataset.disc != null) {
    discountInput.value = selectedOption.dataset.disc;
  }
}

function recalcTripExpenseConvertedTotal() {
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const currencyInput = document.getElementById('tripExpenseOrigCurrency');
  const originalAmountInput = document.getElementById('tripExpenseOrigAmount');
  const totalInput = document.getElementById('tripExpenseAmount');
  const rateInput = document.getElementById('tripExpenseConversionRateView');
  const rateWrap = document.getElementById('tripExpenseRateWrap');
  if (!currencyInput || !originalAmountInput || !totalInput) return;
  const originalCurrencyCode = currencyInput.value || defaultCurrencyCode;
  const originalAmountRaw = originalAmountInput.value;
  const conversionRate = getTripExpenseEffectiveRate(originalCurrencyCode);
  if (rateWrap) rateWrap.style.display = originalCurrencyCode === defaultCurrencyCode ? 'none' : '';
  if (rateInput) rateInput.value = formatTripCurrencyHintWithRate(originalCurrencyCode, conversionRate);
  const total = tripConvertedAmount(originalAmountRaw, conversionRate, tripSavedConversion);
  totalInput.value = total === '' ? '' : total.toFixed(2);
}

async function showTripExpenseModal(expenseId = null) {
  if (!_tripDetail) return;
  cleanupExpenseVoiceCapture();
  _expenseVoiceBusy = false;
  if (!expenseId) await ensureTripCurrenciesLoaded(true);
  const showPaymentMode = _tripDetail.show_payment_mode !== false;
  if (showPaymentMode && !_bankAccounts.length) {
    const banksData = await api('/api/banks');
    _bankAccounts = banksData?.accounts || [];
  }
  if (showPaymentMode) await getCcCardsForForm();
  const expense = expenseId ? _findTripExpenseById(expenseId) : null;
  if (expenseId && !expense) return;
  tripSavedConversion = expense ? savedTripConversion(expense) : null;
  const defaultCurrencyCode = _currentUser?.currency_code || 'INR';
  const originalCurrencyCode = expense?.original_currency_code || defaultCurrencyCode;
  const originalAmount = expense?.original_amount ?? expense?.amount ?? '';
  const currentConversionRate = getTripExpenseEffectiveRate(originalCurrencyCode);
  const quantityValue = Number(expense?.quantity ?? 1);
  const normalizedQuantity = Number.isFinite(quantityValue) && quantityValue > 0 ? quantityValue : 1;
  const derivedUnitPrice = originalAmount !== '' && Number.isFinite(Number(originalAmount)) && normalizedQuantity > 0
    ? (Math.round((Number(originalAmount) / normalizedQuantity) * 100) / 100)
    : null;
  const displayUnitPrice = derivedUnitPrice != null
    ? derivedUnitPrice
    : (expense?.unit_price ?? expense?.amount ?? '');
  const convertedTotal = expense?.amount ?? '';
  const currencyOptions = expense ? [originalCurrencyCode] : (_tripCurrencies?.length ? _tripCurrencies : [{ currency_code: defaultCurrencyCode }])
    .map((item) => String(item.currency_code || '').toUpperCase())
    .filter((code, index, arr) => code && arr.indexOf(code) === index);
  const members = _tripDetail.members || [];
  const fallbackPaidByKey = expense
    ? _resolveTripExpenseMemberUiKey(expense?.paid_by_key, expense?.paid_by_name, members)
    : (members[0] ? _memberKey(members[0]) : 'self');
  const resolvedSplitShares = expense?.splits?.length
    ? (expense.splits || []).map((split) => ({
        key: _resolveTripExpenseMemberUiKey(split?.member_key, split?.member_name, members),
        share: split?.share_amount,
      }))
    : [];
  const selectedKeys = resolvedSplitShares.length
    ? new Set(resolvedSplitShares.map((split) => split.key))
    : new Set([fallbackPaidByKey]);
  _tripExpSel = selectedKeys;
  _tripExpIsSettlement = isTripSettlementExpense(expense);
  _tripExpPaidBy = fallbackPaidByKey;
  _tripExpMode = _tripExpIsSettlement ? 'equal' : (expense?.split_mode || 'equal');
  _tripExpValues = resolvedSplitShares.length
    ? (_normalizeStoredSplitValues(_tripExpMode, expense?.split_values, resolvedSplitShares) || _restoreSplitValues(
        _tripExpMode,
        resolvedSplitShares,
        parseFloat(expense.amount) || 0
      ))
    : {};
  if (_tripExpIsSettlement && _tripExpSel.has(_tripExpPaidBy)) _tripExpSel.delete(_tripExpPaidBy);
  const paymentMode = expense?.card_id ? 'card' : expense?.bank_account_id ? 'bank' : 'none';
  const selectedCard = (_ccCards || []).find((card) => String(card.id) === String(expense?.card_id || '')) || _ccCards?.[0] || null;
  const cardDiscount = expense?.card_discount_pct != null ? expense.card_discount_pct : Number(selectedCard?.default_discount_pct || 0);
  const splitModeChips = SPLIT_MODES.map((mode) =>
    `<button class="chip split-mode-chip ${_tripExpMode === mode.key ? 'active' : ''}" data-mode="${mode.key}" onclick="tripSetSplitMode('${mode.key}')">${mode.label}</button>`
  ).join('');
  const participantChips = members.map((member) => {
    const key = _memberKey(member);
    const selected = _tripExpSel.has(key);
    return `<span style="display:inline-flex;align-items:center;max-width:100%;border:1px solid var(--border);border-radius:9px">
      <button type="button" class="fr-chip ${selected ? 'sel' : ''}" style="margin:0;min-width:0;overflow-wrap:anywhere" onclick="tripToggleMember('${key}')">
      <span class="cbox ${selected ? 'chk' : ''}">${selected ? '&#10003;' : ''}</span>${escHtml(member.member_name)}
      </button>
      <button type="button" class="trip-only-member" style="padding:8px 10px;border:0;background:transparent;color:var(--em);font-weight:600;cursor:pointer" aria-label="Select only ${escHtml(member.member_name)}" onclick="tripSelectOnlyMember('${key}')" ${_tripExpIsSettlement ? 'hidden' : ''}>Only</button>
    </span>`;
  }).join('');
  openModal(expense ? 'Edit Trip Expense' : 'Add Trip Expense', `
    ${renderExpenseVoiceCard('trip')}
    <div class="fg">
      <label class="fl full">Expense Date *
        <input class="fi" type="date" id="tripExpenseDate" value="${normalizeInputDate(expense?.expense_date) || todayStr()}">
      </label>
      <label class="fl full" id="tripExpenseDetailsRow">Details *
        <input class="fi" id="tripExpenseDetails" placeholder="Hotel advance, petrol, dinner..." value="${escHtml(expense?.details || '')}">
      </label>
      <label class="fl full" id="tripSettlementDetailsRow" style="display:none">Details
        <input class="fi" value="Settlement" readonly>
      </label>
      <label class="fl">Quantity
        <input class="fi" id="tripExpenseQty" type="number" min="0" step="0.01" value="${normalizedQuantity}" oninput="tripExpenseAutoTotal()">
      </label>
      <label class="fl">Price
        <input class="fi" id="tripExpensePrice" type="number" min="0" step="0.01" value="${displayUnitPrice}" oninput="tripExpenseAutoTotal()">
      </label>
      <label class="fl">Total *
        <input class="fi" id="tripExpenseAmount" type="number" min="0" step="0.01" value="${convertedTotal}" readonly>
      </label>
      <label class="fl">Original Currency
        <select class="fi" id="tripExpenseOrigCurrency" ${expense ? 'disabled' : ''} onchange="tripExpenseCurrencyChanged()">
          ${currencyOptions.map((code) => `<option value="${code}" ${code === originalCurrencyCode ? 'selected' : ''}>${code}</option>`).join('')}
        </select>
      </label>
      <label class="fl">Original Amount
        <input class="fi" id="tripExpenseOrigAmount" type="number" min="0" step="0.01" value="${originalAmount}" oninput="tripExpenseCurrencyChanged()">
      </label>
      <label class="fl" id="tripExpenseRateWrap">Conversion
        <input class="fi" id="tripExpenseConversionRateView" type="text" value="${escHtml(formatTripCurrencyHintWithRate(originalCurrencyCode, currentConversionRate))}" readonly>
      </label>
      <label class="fl">Paid By
        <select class="fi" id="tripExpensePaidBy" onchange="tripExpenseChangePaidBy(this.value)">
          ${members.map((member) => {
            const key = _memberKey(member);
            return `<option value="${escHtml(key)}" ${String(key) === String(_tripExpPaidBy) ? 'selected' : ''}>${escHtml(member.member_name)}</option>`;
          }).join('')}
        </select>
      </label>
      ${showPaymentMode ? `<div class="full" id="tripExpenseLedgerSection" style="${_tripExpIsSettlement ? 'display:none' : ''};margin-top:2px;padding:14px;border:1px solid var(--border);border-radius:14px;background:#f8fbf9">
        <div class="fg">
          <label class="fl">Payment Mode
            <select class="fi" id="tripExpensePaymentMode" onchange="tripExpenseToggleLedgerFields()">
              <option value="none" ${paymentMode === 'none' ? 'selected' : ''}>Trip only</option>
              <option value="bank" ${paymentMode === 'bank' ? 'selected' : ''}>Deduct from bank</option>
              <option value="card" ${paymentMode === 'card' ? 'selected' : ''}>Charge to credit card</option>
            </select>
          </label>
          <label class="fl full" id="tripExpenseBankRow" style="${!_tripExpIsSettlement && paymentMode === 'bank' ? '' : 'display:none'}">Bank Account
            <select class="fi" id="tripExpenseBank">${tripExpenseBankOptionsHtml(expense?.bank_account_id || '')}</select>
          </label>
          <div class="full" id="tripExpenseCardRow" style="${!_tripExpIsSettlement && paymentMode === 'card' ? '' : 'display:none'}">
            <div class="fg">
              <label class="fl">Credit Card
                <select class="fi" id="tripExpenseCard" onchange="tripExpenseCardChanged()">${tripExpenseCardOptionsHtml(expense?.card_id || '')}</select>
              </label>
              <label class="fl">Discount %
                <input class="fi" type="number" min="0" max="100" step="0.1" id="tripExpenseCardDiscount" value="${escHtml(String(cardDiscount || 0))}">
              </label>
            </div>
          </div>
        </div>
      </div>` : ''}
      <label class="fl full">Entry Type
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button type="button" class="chip trip-entry-kind-chip ${_tripExpIsSettlement ? '' : 'active'}" data-entry-kind="expense" onclick="tripExpenseSetEntryKind('expense')">Expense</button>
          <button type="button" class="chip trip-entry-kind-chip ${_tripExpIsSettlement ? 'active' : ''}" data-entry-kind="settlement" onclick="tripExpenseSetEntryKind('settlement')">Payment / Settlement</button>
        </div>
        <small>Expenses increase trip spending. Payments / settlements record money sent to another member and only update balances.</small>
      </label>
      <label class="fl full">Notes
        <textarea class="fi" id="tripExpenseNotes" rows="3" placeholder="Optional notes">${escHtml(expense?.notes || '')}</textarea>
      </label>
    </div>
    <div class="card" style="padding:14px 16px;margin-top:12px">
      <div id="tripExpenseParticipantTitle" style="font-size:13px;font-weight:700;margin-bottom:8px">${_tripExpIsSettlement ? 'Select Receiver' : 'Share Expense With Members'}</div>
      <div id="tripExpenseShareHelp" style="font-size:12px;color:var(--t2);margin-bottom:10px">${_tripExpIsSettlement ? 'Select exactly one receiving member. This records a member-to-member payment and updates balances without increasing the trip total.' : 'Tap Only beside a name to assign the full cost to that member. Paid By stays the same.'}</div>
      <div id="tripExpensePayeeHint" style="font-size:12px;color:var(--t2);margin-bottom:10px;display:${_tripExpIsSettlement ? 'block' : 'none'}">Tip: set Paid By to the person sending money, then select the member receiving it.</div>
      <div id="tripDivChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">${participantChips}</div>
      <div id="tripExpenseSplitModesLabel" style="font-size:12px;color:var(--t2);margin-bottom:6px;display:${_tripExpIsSettlement ? 'none' : 'block'}">Split Mode</div>
      <div id="tripExpenseSplitModes" style="display:${_tripExpIsSettlement ? 'none' : 'flex'};flex-wrap:wrap;gap:6px;margin-bottom:10px">${splitModeChips}</div>
      <div id="tripSplitInputs"></div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" id="tripExpenseSave" onclick="saveTripExpenseModal(${expense?.id || 'null'})">${expense ? 'Save Expense' : 'Add Expense'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `);
  tripExpenseCurrencyChanged();
  tripExpenseSetEntryKind(_tripExpIsSettlement ? 'settlement' : 'expense');
  tripExpenseToggleLedgerFields();
  tripUpdateSplitInputs();
}

function tripExpenseAutoTotal() {
  const qty = parseFloat(document.getElementById('tripExpenseQty')?.value || 0);
  const price = parseFloat(document.getElementById('tripExpensePrice')?.value || 0);
  const originalAmountInput = document.getElementById('tripExpenseOrigAmount');
  const totalInput = document.getElementById('tripExpenseAmount');
  if (!totalInput) return;
  if (qty > 0 && price >= 0) {
    const originalTotal = (Math.round(qty * price * 100) / 100).toFixed(2);
    if (originalAmountInput) originalAmountInput.value = originalTotal;
  }
  recalcTripExpenseConvertedTotal();
  tripHandleAmountChange();
}

function tripExpenseCurrencyChanged() {
  recalcTripExpenseConvertedTotal();
  tripHandleAmountChange();
}

function tripExpenseChangePaidBy(key) {
  _tripExpPaidBy = key;
  if (_tripExpIsSettlement) {
    if (_tripExpSel.has(key)) _tripExpSel.delete(key);
  }
  tripRefreshSelectionChips();
  tripHandleAmountChange();
}


async function saveTripExpenseModal(expenseId = null) {
  if (!_selectedTripId) return;
  const amountValue = document.getElementById('tripExpenseAmount')?.value || null;
  const members = _tripDetail?.members || [];
  const payer = members.find((member) => String(_memberKey(member)) === String(_tripExpPaidBy));
  if (!payer) {
    toast('Choose who paid this expense', 'warning');
    return;
  }
  if (_tripExpSel.size === 0) {
    toast('Select at least one member', 'warning');
    return;
  }
  const amountNumber = parseFloat(amountValue || 0);
  if (!(amountNumber > 0)) {
    toast('Enter a valid amount', 'warning');
    return;
  }
  let shares = [];
  if (_tripExpIsSettlement) {
    const people = _tripSelectedPeople();
    if (people.length !== 1) {
      toast('Select exactly one receiving member for a payment entry', 'warning');
      return;
    }
    if (String(people[0].key) === String(_tripExpPaidBy)) {
      toast('Receiver must be different from paid by member', 'warning');
      return;
    }
    shares = [{ key: people[0].key, name: people[0].name, share: amountNumber }];
  } else {
    const people = _tripSelectedPeople();
    const result = computeShares(amountNumber, _tripExpMode, people, _tripExpValues);
    if (!result.valid) {
      toast(result.error || 'Invalid split', 'warning');
      return;
    }
    shares = result.shares;
  }
  const body = {
    expense_type: _tripExpIsSettlement ? 'Settlement' : undefined,
    details: _tripExpIsSettlement ? 'Settlement' : document.getElementById('tripExpenseDetails')?.value.trim(),
    expense_date: document.getElementById('tripExpenseDate')?.value,
    quantity: document.getElementById('tripExpenseQty')?.value || null,
    unit_price: document.getElementById('tripExpensePrice')?.value || null,
    amount: amountValue,
    original_currency_code: document.getElementById('tripExpenseOrigCurrency')?.value || (_currentUser?.currency_code || 'INR'),
    original_amount: document.getElementById('tripExpenseOrigAmount')?.value || amountValue,
    conversion_rate: getTripExpenseEffectiveRate(document.getElementById('tripExpenseOrigCurrency')?.value || (_currentUser?.currency_code || 'INR')) || 1,
    notes: document.getElementById('tripExpenseNotes')?.value.trim() || null,
    paid_by_key: _tripExpPaidBy,
    paid_by_name: payer.member_name,
    split_mode: _tripExpIsSettlement ? 'settlement' : _tripExpMode,
    split_values: !_tripExpIsSettlement && _tripExpMode !== 'equal' ? _tripExpValues : null,
    splits: shares.map((share) => ({ member_key: share.key, member_name: share.name, share_amount: share.share })),
    bank_account_id: null,
    card_id: null,
    card_discount_pct: 0,
  };
  const paymentMode = !_tripExpIsSettlement ? (document.getElementById('tripExpensePaymentMode')?.value || 'none') : 'none';
  if (paymentMode === 'bank') {
    body.bank_account_id = parseInt(document.getElementById('tripExpenseBank')?.value || '', 10) || null;
    if (!body.bank_account_id) {
      toast('Choose a bank account', 'warning');
      return;
    }
  } else if (paymentMode === 'card') {
    body.card_id = parseInt(document.getElementById('tripExpenseCard')?.value || '', 10) || null;
    body.card_discount_pct = parseFloat(document.getElementById('tripExpenseCardDiscount')?.value || '0') || 0;
    if (!body.card_id) {
      toast('Choose a credit card', 'warning');
      return;
    }
  }
  if (!_tripExpIsSettlement && !body.details) {
    toast('Expense details are required', 'warning');
    return;
  }
  if (!body.expense_date) {
    toast('Date is required', 'warning');
    return;
  }
  const result = await api(expenseId ? `/api/trips/${_selectedTripId}/expenses/${expenseId}` : `/api/trips/${_selectedTripId}/expenses`, {
    method: expenseId ? 'PUT' : 'POST',
    body,
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  closeModal();
  toast(expenseId ? (_tripExpIsSettlement ? 'Payment updated' : 'Expense updated') : (_tripExpIsSettlement ? 'Payment added' : 'Expense added'), 'success');
  _tripExpIsSettlement = false;
  _tripExpMode = 'equal';
  _tripExpValues = {};
  await openTripDetail(_selectedTripId);
}

async function tripDeleteExpense(expenseId) {
  if (!await confirmDialog('Delete this trip expense?')) return;
  const result = await api(`/api/trips/${_selectedTripId}/expenses/${expenseId}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Expense deleted', 'success');
  await openTripDetail(_selectedTripId);
}

async function tripDeleteAllExpenses() {
  if (!_selectedTripId || !_tripDetail) return;
  const count = Array.isArray(_tripDetail.expenses) ? _tripDetail.expenses.length : 0;
  if (!count) {
    toast('No expenses to delete', 'warning');
    return;
  }
  const tripName = _tripDetail.destination || _tripDetail.name || 'this trip';
  if (!await confirmDialog(`Delete all ${count} expenses inside "${tripName}"?`)) return;
  const result = await api(`/api/trips/${_selectedTripId}/expenses`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('All trip expenses deleted', 'success');
  await openTripDetail(_selectedTripId);
}

async function tripDelete(tripId) {
  const targetId = tripId || _selectedTripId;
  const trip = (_tripDetail && String(_tripDetail.id) === String(targetId))
    ? _tripDetail
    : (_trips.find((row) => String(row.id) === String(targetId)) || null);
  if (!targetId || !trip) return;
  if (!await confirmDialog(`Delete trip "${trip.destination || trip.name}" and all its expenses?`)) return;
  const result = await api(`/api/trips/${targetId}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  toast('Trip deleted', 'success');
  await loadTrips();
}

function showTripExpenseExcelImport(tripId = null) {
  const targetId = tripId || _selectedTripId;
  if (!targetId) {
    toast('Open a trip first', 'warning');
    return;
  }
  openModal('Import Trip Expenses From Excel', `
    <div style="background:var(--green-l);border-radius:10px;padding:12px 16px;margin-bottom:16px;font-size:12px;color:var(--t2)">
      <div style="font-weight:700;color:var(--green);margin-bottom:6px">Import expenses directly into this trip</div>
      <div>You can import detailed trip sheets like hotel, petrol, food, and other expense tables from your workbook.</div>
      <div style="margin-top:4px">You can also import shared split sheets with columns like <b>Date</b>, <b>Thing</b>, <b>Amount</b>, and <b>Equal Divide</b>. Codes like <b>HD</b> will split the row equally between matching trip members.</div>
    </div>
    <div class="fg" style="margin-bottom:14px">
      <label class="fl full">File (.xlsx / .xls / .ods)
        <input type="file" accept=".xlsx,.xls,.ods" id="tripExpenseXlsxFile" class="fi">
      </label>
      <label class="fl">Password (if protected)
        <input type="password" id="tripExpenseXlsxPass" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      <label class="fl" style="justify-content:flex-end;padding-top:20px">
        <button class="btn btn-p" onclick="loadTripExpenseExcelSheets(${targetId})">Load Sheets &rarr;</button>
      </label>
    </div>
    <div id="tripExpenseXlsxSheetArea"></div>
    <div id="tripExpenseXlsxPreview"></div>
  `);
}

function getSelectedTripExpenseSheets() {
  return [...document.querySelectorAll('.trip-expense-xlsx-sheet-cb:checked')].map((checkbox) => checkbox.value);
}

async function loadTripExpenseExcelSheets(tripId = null) {
  const targetId = tripId || _selectedTripId;
  const file = document.getElementById('tripExpenseXlsxFile')?.files?.[0];
  if (!targetId) {
    toast('Open a trip first', 'warning');
    return;
  }
  if (!file) {
    toast('Please select a file first', 'warning');
    return;
  }
  const password = document.getElementById('tripExpenseXlsxPass')?.value || '';
  document.getElementById('tripExpenseXlsxSheetArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-bottom:10px">Reading file...</div>`;
  document.getElementById('tripExpenseXlsxPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  if (password) fd.append('password', password);
  const res = await fetch(`/api/trips/${targetId}/expenses/import-excel/sheets`, { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('tripExpenseXlsxSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`;
    return;
  }
  const checkboxes = (data.sheets || []).map((sheet, index) => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;cursor:pointer;background:var(--bg);margin-bottom:4px">
      <input type="checkbox" class="trip-expense-xlsx-sheet-cb" value="${sheet}" ${index === 0 ? 'checked' : ''} onchange="document.getElementById('tripExpenseXlsxPreview').innerHTML=''">
      <span style="font-size:13px">${sheet}</span>
    </label>
  `).join('');
  document.getElementById('tripExpenseXlsxSheetArea').innerHTML = `
    <div style="margin-bottom:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:12px;font-weight:600;color:var(--t2)">SELECT SHEETS</span>
        <span style="font-size:11px;color:var(--t3);cursor:pointer" onclick="document.querySelectorAll('.trip-expense-xlsx-sheet-cb').forEach(c=>c.checked=true)">Select all</span>
      </div>
      ${checkboxes}
    </div>
    <button class="btn btn-s" onclick="previewTripExpenseExcelImport(${targetId})">Preview &rarr;</button>
  `;
  if ((data.sheets || []).length === 1) previewTripExpenseExcelImport(targetId);
}

async function previewTripExpenseExcelImport(tripId = null) {
  const targetId = tripId || _selectedTripId;
  const file = document.getElementById('tripExpenseXlsxFile')?.files?.[0];
  const sheets = getSelectedTripExpenseSheets();
  const password = document.getElementById('tripExpenseXlsxPass')?.value || '';
  if (!targetId || !file) return;
  if (!sheets.length) {
    toast('Select at least one sheet', 'warning');
    return;
  }
  document.getElementById('tripExpenseXlsxPreview').innerHTML = `<div style="color:var(--t3);font-size:13px">Loading preview...</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch(`/api/trips/${targetId}/expenses/import-excel/preview`, { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('tripExpenseXlsxPreview').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`;
    return;
  }
  if (!data.count) {
    document.getElementById('tripExpenseXlsxPreview').innerHTML = `<p style="color:var(--amber);font-size:13px">No valid expense rows found. Try a different sheet selection or workbook layout.</p>`;
    return;
  }
  document.getElementById('tripExpenseXlsxPreview').innerHTML = `
    <p style="font-size:13px;margin-bottom:10px">Found <b>${data.count}</b> valid expense row${data.count !== 1 ? 's' : ''} <span style="color:var(--t3)">(${data.skipped} skipped)</span></p>
    <div style="max-height:260px;overflow:auto;margin-bottom:14px">
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Type</th><th>Details</th><th class="td-m">Qty</th><th class="td-m">Price</th><th class="td-m">Amount</th></tr></thead>
        <tbody>${(data.preview || []).map((expense) => `<tr>
          <td>${expense.expense_date ? fmtDate(expense.expense_date) : '-'}</td>
          <td>${escHtml(expense.expense_type || '-')}</td>
          <td>${escHtml(expense.details || '-')}</td>
          <td class="td-m">${expense.quantity != null ? escHtml(String(expense.quantity)) : '-'}</td>
          <td class="td-m">${escHtml(tripExpenseDisplayMoney(expense).price || '-')}</td>
          <td class="td-m">${tripExpenseAmountHtml(expense)}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="doTripExpenseExcelImport(${targetId})">Import ${data.count} Expense Row${data.count !== 1 ? 's' : ''}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `;
}

async function doTripExpenseExcelImport(tripId = null) {
  const targetId = tripId || _selectedTripId;
  const file = document.getElementById('tripExpenseXlsxFile')?.files?.[0];
  const sheets = getSelectedTripExpenseSheets();
  const password = document.getElementById('tripExpenseXlsxPass')?.value || '';
  if (!targetId || !file || !sheets.length) return;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch(`/api/trips/${targetId}/expenses/import-excel`, { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) {
    toast(`Imported ${data.imported} trip expense item${data.imported !== 1 ? 's' : ''}`, 'success');
    closeModal();
    await openTripDetail(targetId);
  } else {
    toast(`Trip expense import failed: ${data.error || 'Unknown error'}`, 'error');
  }
}

function showTripExcelImport() {
  openModal('Import Trips From Excel', `
    <div style="background:var(--green-l);border-radius:10px;padding:12px 16px;margin-bottom:16px;font-size:12px;color:var(--t2)">
      <div style="font-weight:700;color:var(--green);margin-bottom:6px">Supported Excel styles</div>
      <div>1. Summary sheet with columns like Destination, Start date, End date, Total Distance, Total Expenditure, Status, Category, Members, Transport Mode.</div>
      <div style="margin-top:4px">2. Detailed trip sheet like your travel workbook with Location, Start Date, End Date, Total Distance Travelled, Persons, and grouped expense tables.</div>
    </div>
    <div class="fg" style="margin-bottom:14px">
      <label class="fl full">File (.xlsx / .xls / .ods)
        <input type="file" accept=".xlsx,.xls,.ods" id="tripXlsxFile" class="fi">
      </label>
      <label class="fl">Password (if protected)
        <input type="password" id="tripXlsxPass" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      <label class="fl" style="justify-content:flex-end;padding-top:20px">
        <button class="btn btn-p" onclick="loadTripExcelSheets()">Load Sheets &rarr;</button>
      </label>
    </div>
    <div id="tripXlsxSheetArea"></div>
    <div id="tripXlsxPreview"></div>
  `);
}

function getSelectedTripSheets() {
  return [...document.querySelectorAll('.trip-xlsx-sheet-cb:checked')].map((checkbox) => checkbox.value);
}

async function loadTripExcelSheets() {
  const file = document.getElementById('tripXlsxFile')?.files?.[0];
  if (!file) {
    toast('Please select a file first', 'warning');
    return;
  }
  const password = document.getElementById('tripXlsxPass')?.value || '';
  document.getElementById('tripXlsxSheetArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-bottom:10px">Reading file...</div>`;
  document.getElementById('tripXlsxPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  if (password) fd.append('password', password);
  const res = await fetch('/api/trips/import-excel/sheets', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('tripXlsxSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`;
    return;
  }
  const checkboxes = (data.sheets || []).map((sheet, index) => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;cursor:pointer;background:var(--bg);margin-bottom:4px">
      <input type="checkbox" class="trip-xlsx-sheet-cb" value="${sheet}" ${index === 0 ? 'checked' : ''} onchange="document.getElementById('tripXlsxPreview').innerHTML=''">
      <span style="font-size:13px">${sheet}</span>
    </label>
  `).join('');
  document.getElementById('tripXlsxSheetArea').innerHTML = `
    <div style="margin-bottom:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:12px;font-weight:600;color:var(--t2)">SELECT SHEETS</span>
        <span style="font-size:11px;color:var(--t3);cursor:pointer" onclick="document.querySelectorAll('.trip-xlsx-sheet-cb').forEach(c=>c.checked=true)">Select all</span>
      </div>
      ${checkboxes}
    </div>
    <button class="btn btn-s" onclick="previewTripExcelImport()">Preview &rarr;</button>
  `;
  if ((data.sheets || []).length === 1) previewTripExcelImport();
}

async function previewTripExcelImport() {
  const file = document.getElementById('tripXlsxFile')?.files?.[0];
  const sheets = getSelectedTripSheets();
  const password = document.getElementById('tripXlsxPass')?.value || '';
  if (!file) return;
  if (!sheets.length) {
    toast('Select at least one sheet', 'warning');
    return;
  }
  document.getElementById('tripXlsxPreview').innerHTML = `<div style="color:var(--t3);font-size:13px">Loading preview...</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch('/api/trips/import-excel/preview', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('tripXlsxPreview').innerHTML = `<p style="color:var(--red);font-size:13px">${data.error}</p>`;
    return;
  }
  if (!data.count) {
    document.getElementById('tripXlsxPreview').innerHTML = `<p style="color:var(--amber);font-size:13px">No valid trips found. Try another sheet selection or adjust the workbook layout.</p>`;
    return;
  }
  document.getElementById('tripXlsxPreview').innerHTML = `
    <p style="font-size:13px;margin-bottom:10px">Found <b>${data.count}</b> valid trip${data.count !== 1 ? 's' : ''} <span style="color:var(--t3)">(${data.skipped} sheet${data.skipped !== 1 ? 's' : ''} skipped)</span></p>
    <div style="max-height:260px;overflow:auto;margin-bottom:14px">
      <div class="table-wrap"><table>
        <thead><tr><th>Destination</th><th>Dates</th><th>Status</th><th>Category</th><th class="td-m">Distance</th><th class="td-m">Spend</th><th>Items</th></tr></thead>
        <tbody>${(data.preview || []).map((trip) => `<tr>
          <td>${escHtml(trip.destination || '-')}</td>
          <td>${trip.start_date ? fmtDate(trip.start_date) : '-'} ${trip.end_date ? `to ${fmtDate(trip.end_date)}` : ''}</td>
          <td>${tripStatusBadge(trip.status)}</td>
          <td>${escHtml(trip.category || '-')}</td>
          <td class="td-m">${trip.total_distance != null ? escHtml(String(trip.total_distance)) : '-'}</td>
          <td class="td-m">${fmtCur(trip.total_expenditure || 0)}</td>
          <td>${trip.expense_count || 0} expense item${Number(trip.expense_count || 0) !== 1 ? 's' : ''}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="doTripExcelImport()">Import ${data.count} Trip${data.count !== 1 ? 's' : ''}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `;
}

async function doTripExcelImport() {
  const file = document.getElementById('tripXlsxFile')?.files?.[0];
  const sheets = getSelectedTripSheets();
  const password = document.getElementById('tripXlsxPass')?.value || '';
  if (!file || !sheets.length) return;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  const res = await fetch('/api/trips/import-excel', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) {
    toast(`Imported ${data.imported_trips} trips and ${data.imported_expenses} expense items`, 'success');
    closeModal();
    await loadTrips();
  } else {
    toast(`Trip import failed: ${data.error || 'Unknown error'}`, 'error');
  }
}

async function checkTripInvite(token) {
  const data = await api(`/api/trips/invite/${token}`);
  if (!data?.invite) { toast('Invalid or expired invite link', 'error'); return; }
  const inv = data.invite;
  const confirmed = await confirmDialog(`${inv.owner_name} invited you to join trip "${inv.trip_name}" as "${inv.member_name}".\n\nAccept invite?`);
  if (!confirmed) return;
  const r = await api(`/api/trips/invite/${token}/accept`, { method: 'POST' });
  if (r?.success) {
    toast('Invite accepted! Opening trip...', 'success');
    switchTab('trips');
    await openTripDetail(r.tripId);
  } else {
    toast(r?.error || 'Failed to accept invite', 'error');
  }
}

// â”€â”€â”€ Friends Share Links â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function showFriendsShareModal() {
  const [frData, linksData] = await Promise.all([api('/api/friends'), api('/api/shares')]);
  const friends = frData?.friends || [];
  const links = linksData?.links || [];

  const friendCheckboxes = friends.map(f =>
    `<label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;padding:3px 0">
      <input type="checkbox" class="share-friend-cb" value="${f.id}"> ${escHtml(f.name)} <span style="font-size:11px;color:var(--t3)">(${f.balance > 0 ? '+' : ''}${fmtCur(f.balance)})</span>
    </label>`
  ).join('') || '<div style="color:var(--t3);font-size:12px">No friends yet.</div>';

  const linkRows = links.length === 0
    ? '<div style="font-size:12px;color:var(--t3);padding:8px 0">No share links yet.</div>'
    : links.map(l => {
        const url = `${location.origin}/s/${l.token}`;
        const expired = l.expires_at && l.expires_at < todayStr();
        return `<div style="border:1px solid var(--br);border-radius:10px;padding:12px;margin-bottom:10px;font-size:12px${expired ? ';opacity:0.5' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:6px">
            <div style="color:var(--em);word-break:break-all;line-height:1.5">${url}</div>
            <button class="btn-d" style="color:var(--red);flex-shrink:0;margin-left:8px" onclick="deleteShareLink(${l.id})" title="Delete link">x</button>
          </div>
          <div style="color:var(--t3);line-height:1.5">${expired ? '! Expired' : l.expires_at ? `Expires ${fmtDate(l.expires_at)}` : 'No expiry'} - ${l.view_count} views</div>
          ${!expired ? `<button class="btn btn-g btn-sm" style="margin-top:6px" onclick="navigator.clipboard.writeText('${url}').then(()=>toast('Copied!','success'))">Copy Link</button>` : ''}
        </div>`;
      }).join('');

  openModal('Share Friends List', `
    <div style="font-size:13px;font-weight:600;margin-bottom:10px">Create a new share link</div>
    <div style="margin-bottom:12px">
      <div style="font-size:12px;color:var(--t2);margin-bottom:6px">Friends to include (leave all unchecked = show all)</div>
      <div style="max-height:150px;overflow-y:auto;border:1px solid var(--br);border-radius:6px;padding:8px">${friendCheckboxes}</div>
    </div>
    <div class="fg" style="margin-bottom:12px">
      <label class="fl">Filter Year (optional)<input class="fi" type="number" id="shareYear" placeholder="e.g. 2025" min="2020" max="2030"></label>
      <label class="fl">Filter Month (optional)<input class="fi" type="number" id="shareMonth" placeholder="1-12" min="1" max="12"></label>
      <label class="fl">Expires on (optional)<input class="fi" type="date" id="shareExpiry"></label>
    </div>
    <div class="fa" style="margin-bottom:16px">
      <button class="btn btn-p btn-sm" onclick="createShareLink()">Create Link</button>
    </div>
    <div style="border-top:1px solid var(--br);padding-top:14px">
      <div style="font-size:13px;font-weight:600;margin-bottom:8px">Existing links</div>
      <div id="shareLinksList">${linkRows}</div>
    </div>`);
}

async function createShareLink() {
  const year = parseInt(document.getElementById('shareYear').value) || null;
  const month = parseInt(document.getElementById('shareMonth').value) || null;
  const expires_at = document.getElementById('shareExpiry').value || null;
  const friendIds = [];
  document.querySelectorAll('.share-friend-cb:checked').forEach(cb => friendIds.push(parseInt(cb.value)));
  const filters = {};
  if (year) filters.year = year;
  if (month) filters.month = month;
  if (friendIds.length > 0) filters.friend_ids = friendIds;
  const r = await api('/api/shares', { method: 'POST', body: { filters, expires_at } });
  if (r?.token) {
    toast('Share link created!', 'success');
    showFriendsShareModal(); // refresh modal
  } else toast(r?.error || 'Failed', 'error');
}

async function deleteShareLink(id) {
  if (!await confirmDialog('Delete this share link? Anyone with it will no longer be able to access it.')) return;
  await api(`/api/shares/${id}`, { method: 'DELETE' });
  toast('Link deleted', 'success');
  showFriendsShareModal();
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// ADMIN PANEL
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
let adminSection = 'users'; // users | expense_stats | public_stats | plans | subscriptions | notifications | portal_access | ai | currencies
let _adminBackupDownloading = false;
let _adminExpenseStatsSearch = '';
let _adminNotifUsers = [];
let _adminNotifSelected = new Set();
let _adminNotifSearch = '';
let _adminNotifPlanFilter = 'all';
let _adminNotifPlans = [];
let _adminNotifUserIndex = new Map();
let _adminNotifDraftTitle = '';
let _adminNotifDraftMessage = '';
let _adminNotifListScrollTop = 0;
let _adminNotifLastResult = null;
let _adminPushState = {
  dashboard: null,
  tab: 'campaigns',
  campaigns: [],
  campaignPagination: { page: 1, page_size: 12, total: 0, total_pages: 1 },
  campaignFilters: { search: '', status: 'all' },
  templates: [],
  logs: [],
  logsPagination: { page: 1, page_size: 20, total: 0, total_pages: 1 },
  logFilters: { search: '', status: 'all', from_date: '', to_date: '' },
  devices: [],
  devicesPagination: { page: 1, page_size: 20, total: 0, total_pages: 1 },
  deviceSearch: '',
  users: [],
  userPagination: { page: 1, page_size: 10, total: 0, total_pages: 1 },
  userSearch: '',
  selectedUsers: new Set(),
  plans: [],
  editor: null,
};
let _adminPortalAccessState = {
  logs: [],
  summary: null,
  page: 1,
  page_size: 20,
  total: 0,
  total_pages: 1,
  filters: {
    portal_type: 'all',
    access_kind: 'all',
    search: '',
    from_date: '',
    to_date: '',
  },
};
let _adminAiDays = 30;
let _adminAiReport = null;
let _adminAiTestResult = null;
let _adminAiTestError = '';
let _adminAiLoadError = '';
let _adminPublicStats = null;
let _adminExpenseStats = null;
let _adminAiTrainingDraft = null;

const ADMIN_AI_INTENTS = [
  { key: 'top_expenses', label: 'Most Expensive Item', description: 'Find the highest recent expense or top expense list.', examples: ['what is the most expensive item', 'what are my top expenses'] },
  { key: 'top_expense_year', label: 'Highest Spend Year', description: 'Tell which year had the most total spending.', examples: ['which year did i spend the most'] },
  { key: 'expense_year_total', label: 'Yearly Expense Total', description: 'Show total spending for a year.', examples: ['what is my total expense this year'] },
  { key: 'fair_expense_year', label: 'Fair Expense Total', description: 'Show fair spending for a year.', examples: ['what is my fair expense this year'] },
  { key: 'extra_expense_year', label: 'Extra Expense Total', description: 'Show extra spending for a year.', examples: ['what is my extra expense this year'] },
  { key: 'expense_month_total', label: 'Monthly Expense Total', description: 'Show spending for a given month.', examples: ['what did i spend this month'] },
  { key: 'expense_month_comparison', label: 'Month Comparison', description: 'Compare one month with another.', examples: ['compare this month vs last month'] },
  { key: 'expenses_last_3_months', label: 'Last 3 Months', description: 'Summarize last 3 months of spending.', examples: ['how much did i spend in the last 3 months'] },
  { key: 'expenses_last_6_months', label: 'Last 6 Months', description: 'Summarize last 6 months of spending.', examples: ['how much did i spend in the last 6 months'] },
  { key: 'recent_expenses', label: 'Recent Expenses', description: 'List the latest expenses or transactions.', examples: ['show my recent transactions'] },
  { key: 'category_total', label: 'Category Spend', description: 'Show spending for one category.', examples: ['how much did i spend on groceries'] },
  { key: 'top_category', label: 'Top Category', description: 'Find the category with the most spend.', examples: ['what is my top category'] },
  { key: 'friend_balance', label: 'Friend Balance', description: 'Show balance with a named friend.', examples: ['does neena owe me money'] },
  { key: 'friends_owe_me', label: 'Who Owes Me', description: 'List friends who owe you money.', examples: ['who owes me money'] },
  { key: 'i_owe_friends', label: 'I Owe Friends', description: 'List friends you owe money to.', examples: ['do i owe anyone'] },
  { key: 'trip_summary', label: 'Trip Summary', description: 'Show totals for a named trip.', examples: ['how much did i spend on goa trip'] },
  { key: 'trip_list', label: 'Trip List', description: 'List trips.', examples: ['show my trips'] },
  { key: 'expense_day_total', label: 'Day Expense Total', description: 'Show spending for a specific date.', examples: ['how much did i spend on 17 april 2026'] },
  { key: 'expense_today_total', label: 'Today Expense Total', description: 'Show total spending for today.', examples: ['what did i spend today', 'total my today expenses'] },
  { key: 'credit_card_detail', label: 'Credit Card Detail', description: 'Show due, spent, or limit for a card.', examples: ['what is the due on hdfc card'] },
  { key: 'credit_card_due', label: 'Credit Card Due', description: 'Show all current card dues.', examples: ['how much is my credit card due this month'] },
  { key: 'active_emis', label: 'Active EMIs', description: 'List active or pending EMI records.', examples: ['which emis are active'] },
  { key: 'recurring_payments', label: 'Recurring Payments', description: 'Show recurring and planner dues.', examples: ['what are my recurring monthly payments'] },
  { key: 'bank_balances', label: 'Bank Balances', description: 'Show bank totals and spendable balance.', examples: ['show my bank balances'] },
  { key: 'financial_overview', label: 'Financial Overview', description: 'Give a broad summary of finances.', examples: ['show my financial overview'] },
];

const ALL_PAGES = [
  { key: 'dashboard',   label: 'Dashboard' },
  { key: 'expenses',    label: 'Expenses' },
  { key: 'friends',     label: 'Friends & Loans' },
  { key: 'divide',      label: 'Split Expenses' },
  { key: 'livesplit',   label: 'Live Split' },
  { key: 'petroldivide', label: 'Divide Petrol' },
  { key: 'petrol_fake',  label: 'Petrol - Allow Fake Entries' },
  { key: 'trips',       label: 'Trips' },
  { key: 'reports',     label: 'Reports' },
  { key: 'emi',         label: 'EMI Calculator' },
  { key: 'emitracker',  label: 'My EMIs' },
  { key: 'friendemis',  label: 'Friend EMIs' },
  { key: 'creditcards', label: 'Credit Cards' },
  { key: 'creditcard_bill_match', label: 'Credit Card Bill PDF Verify' },
  { key: 'banks',       label: 'Bank Accounts' },
  { key: 'planner',     label: 'Planner' },
  { key: 'societies',   label: 'Societies' },
  { key: 'tenants',     label: 'Tenants' },
  { key: 'videos',      label: 'Videos' },
  { key: 'schoolkids',  label: 'School Kids' },
  { key: 'tracker',     label: 'Daily Tracker' },
  { key: 'habittracker', label: 'Habit Tracker' },
  { key: 'expense_scan', label: 'Scan Image' },
  { key: 'smartcapture', label: 'Smart Capture' },
  { key: 'recurring',   label: 'Recurring' },
  { key: 'ailookup',    label: 'AI Lookup' },
  { key: 'notifications', label: 'Notifications' },
];
const AI_LOOKUP_MODE_OPTIONS = [
  { key: 'none', label: 'None' },
  { key: 'offline', label: 'Offline only' },
  { key: 'online', label: 'Online only' },
  { key: 'both', label: 'Both' },
];

async function loadAdmin() {
  if (_userRole !== 'admin') {
    document.getElementById('main').innerHTML = '<div class="tab-content"><div style="text-align:center;padding:60px;color:var(--t3)">Access denied</div></div>';
    return;
  }
  renderAdminShell();
  if (adminSection === 'users') await loadAdminUsers();
  else if (adminSection === 'societies') await loadAdminSocieties();
  else if (adminSection === 'expense_stats') await loadAdminExpenseStats();
  else if (adminSection === 'public_stats') await loadAdminPublicStats();
  else if (adminSection === 'plans') await loadAdminPlans();
  else if (adminSection === 'subscriptions') await loadAdminSubscriptions();
  else if (adminSection === 'currencies') await loadAdminCurrencies();
  else if (adminSection === 'notifications') await loadAdminNotifications();
  else if (adminSection === 'portal_access') await loadAdminPortalAccess();
  else if (adminSection === 'ai') await loadAdminAiLearning();
}

async function adminDownloadDatabaseBackup() {
  if (_adminBackupDownloading) return;
  _adminBackupDownloading = true;
  syncAdminBackupButton();
  try {
    const res = await fetch('/api/admin/database/backup/download', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      let message = 'Could not download database backup.';
      try {
        const data = await res.json();
        if (data?.error) message = data.error;
      } catch (_err) {}
      throw new Error(message);
    }
    const blob = await res.blob();
    const disposition = String(res.headers.get('content-disposition') || '');
    const fileNameMatch = disposition.match(/filename\*?=(?:UTF-8''|\"?)([^\";]+)/i);
    const fileName = fileNameMatch?.[1]
      ? decodeURIComponent(fileNameMatch[1].replace(/\"/g, ''))
      : `database-backup-${Date.now()}.sql`;
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
    toast('Database backup downloaded.', 'success');
  } catch (err) {
    toast(err?.message || 'Could not download database backup.', 'error');
  } finally {
    _adminBackupDownloading = false;
    syncAdminBackupButton();
  }
}

async function loadAdminPortalAccess(page = _adminPortalAccessState.page || 1) {
  const filters = _adminPortalAccessState.filters || {};
  const query = new URLSearchParams({
    page: String(page || 1),
    page_size: String(_adminPortalAccessState.page_size || 20),
  });
  if (filters.portal_type && filters.portal_type !== 'all') query.set('portal_type', filters.portal_type);
  if (filters.access_kind && filters.access_kind !== 'all') query.set('access_kind', filters.access_kind);
  if (filters.search) query.set('search', filters.search);
  if (filters.from_date) query.set('from_date', filters.from_date);
  if (filters.to_date) query.set('to_date', filters.to_date);
  const data = await api(`/api/admin/portal-access-logs?${query.toString()}`);
  _adminPortalAccessState.logs = Array.isArray(data?.logs) ? data.logs : [];
  _adminPortalAccessState.summary = data?.summary || null;
  _adminPortalAccessState.page = Number(data?.page || page || 1);
  _adminPortalAccessState.page_size = Number(data?.page_size || _adminPortalAccessState.page_size || 20);
  _adminPortalAccessState.total = Number(data?.total || 0);
  _adminPortalAccessState.total_pages = Number(data?.total_pages || 1);
  renderAdminPortalAccess();
}

function setAdminPortalAccessFilter(key, value) {
  _adminPortalAccessState.filters[key] = value;
}

function applyAdminPortalAccessFilters() {
  _adminPortalAccessState.page = 1;
  loadAdminPortalAccess(1);
}

async function loadAdminCurrencies() {
  const result = await api('/api/admin/currencies');
  if (result?.error) {
    toast(result.error, 'error');
    _adminCurrencies = [];
  } else {
    _adminCurrencies = Array.isArray(result?.currencies) ? result.currencies : [];
  }
  renderAdminCurrencies();
}

async function seedAdminCurrencies() {
  const result = await api('/api/admin/currencies/seed-all', { method: 'POST' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  const dateLabel = result?.rate_date ? ` for ${result.rate_date}` : '';
  toast(`Added ${result?.added || 0}, updated ${result?.updated || 0} currency rate(s)${dateLabel}`, 'success');
  await loadAdminCurrencies();
}

async function syncAdminCurrencyRates() {
  const result = await api('/api/admin/currencies/sync-latest', { method: 'POST' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  const dateLabel = result?.rate_date ? ` for ${result.rate_date}` : '';
  toast(`Updated ${result?.updated || 0} currency rate(s)${dateLabel}`, 'success');
  await loadAdminCurrencies();
}

async function saveAdminCurrency(existingCode = '') {
  const currencyCode = String(document.getElementById('adminCurrencyCode')?.value || existingCode || '').trim().toUpperCase();
  const rateToInr = parseFloat(document.getElementById('adminCurrencyRate')?.value || 0);
  const isActive = String(document.getElementById('adminCurrencyActive')?.value || '1') === '1';
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    toast('Currency code must be a 3-letter code', 'warning');
    return;
  }
  if (!Number.isFinite(rateToInr) || rateToInr <= 0) {
    toast('Rate to INR must be greater than 0', 'warning');
    return;
  }
  const endpoint = existingCode ? `/api/admin/currencies/${encodeURIComponent(existingCode)}` : '/api/admin/currencies';
  const result = await api(endpoint, {
    method: existingCode ? 'PUT' : 'POST',
    body: { currency_code: currencyCode, rate_to_inr: rateToInr, is_active: isActive ? 1 : 0 },
  });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  _tripCurrencies = null;
  closeModal();
  toast(existingCode ? 'Currency updated' : 'Currency added', 'success');
  await loadAdminCurrencies();
}

async function deleteAdminCurrency(currencyCode) {
  if (!await confirmDialog(`Delete currency "${currencyCode}"?`)) return;
  const result = await api(`/api/admin/currencies/${encodeURIComponent(currencyCode)}`, { method: 'DELETE' });
  if (result?.error) {
    toast(result.error, 'error');
    return;
  }
  _tripCurrencies = null;
  toast('Currency deleted', 'success');
  await loadAdminCurrencies();
}

async function loadAdminExpenseStats() {
  const data = await api('/api/admin/expense-stats');
  _adminExpenseStats = data?.stats || null;
  renderAdminExpenseStats();
}

function _adminNotifSelectedUsers() {
  return [..._adminNotifSelected]
    .map((userId) => _adminNotifUserIndex.get(userId))
    .filter(Boolean);
}

function _adminNotifCaptureUiState() {
  const titleInput = document.getElementById('adminNotifTitle');
  const messageInput = document.getElementById('adminNotifMessage');
  const listEl = document.getElementById('adminNotifRecipientList');
  if (titleInput) _adminNotifDraftTitle = titleInput.value || '';
  if (messageInput) _adminNotifDraftMessage = messageInput.value || '';
  if (listEl) _adminNotifListScrollTop = listEl.scrollTop || 0;
}

function _adminNotifRestoreUiState() {
  const listEl = document.getElementById('adminNotifRecipientList');
  if (listEl) listEl.scrollTop = _adminNotifListScrollTop || 0;
}

async function loadAdminPublicStats() {
  const data = await api('/api/admin/public-stats');
  _adminPublicStats = data?.stats || null;
  renderAdminPublicStats();
}

function _adminNotifToggleUser(userId) {
  _adminNotifCaptureUiState();
  if (_adminNotifSelected.has(userId)) _adminNotifSelected.delete(userId);
  else _adminNotifSelected.add(userId);
  renderAdminNotifications();
}

async function adminSavePublicStats() {
  try {
    const appDownloads = Number(document.getElementById('adminPublicAppDownloads')?.value || 0);
    const dailyVisitors = Number(document.getElementById('adminPublicDailyVisitors')?.value || 0);
    if (!Number.isFinite(appDownloads) || appDownloads < 0 || !Number.isFinite(dailyVisitors) || dailyVisitors < 0) {
      toast('Enter valid non-negative values', 'error');
      return;
    }
    const result = await api('/api/admin/public-stats', {
      method: 'PUT',
      body: {
        app_downloads: Math.round(appDownloads),
        daily_visitors: Math.round(dailyVisitors),
      },
    });
    _adminPublicStats = result?.stats || _adminPublicStats;
    toast('Public stats updated', 'success');
    renderAdminPublicStats();
  } catch (err) {
    toast(err?.message || 'Could not update public stats', 'error');
  }
}

function _adminNotifToggleVisible(selectAll) {
  _adminNotifCaptureUiState();
  (_adminNotifUsers || []).forEach((user) => {
    if (!user?.id) return;
    if (selectAll) _adminNotifSelected.add(user.id);
    else _adminNotifSelected.delete(user.id);
  });
  renderAdminNotifications();
}

async function loadAdminNotifications() {
  _adminNotifCaptureUiState();
  const query = new URLSearchParams();
  if (_adminNotifSearch) query.set('search', _adminNotifSearch);
  if (_adminNotifPlanFilter && _adminNotifPlanFilter !== 'all') query.set('plan_id', _adminNotifPlanFilter);
  const [data, plansData] = await Promise.all([
    api(`/api/admin/notifications/users${query.toString() ? `?${query.toString()}` : ''}`),
    api('/api/admin/plans'),
  ]);
  _adminNotifUsers = data?.users || [];
  _adminNotifPlans = (plansData?.plans || []).filter((plan) => !!plan?.id).map((plan) => ({ id: Number(plan.id), name: plan.name || `Plan ${plan.id}` }));
  (_adminNotifUsers || []).forEach((user) => {
    if (user?.id) _adminNotifUserIndex.set(user.id, user);
  });
  renderAdminNotifications();
}

function renderAdminNotifications() {
  const users = _adminNotifUsers || [];
  const selectedUsers = _adminNotifSelectedUsers();
  const selectedReadyUsers = selectedUsers.filter((user) => Number(user.push_device_count || 0) > 0);
  const totalDevices = selectedReadyUsers.reduce((sum, user) => sum + Number(user.push_device_count || 0), 0);
  const allVisibleSelected = users.length > 0 && users.every((user) => _adminNotifSelected.has(user.id));
  const planOptions = ['<option value="all">All plans</option>']
    .concat((_adminNotifPlans || []).map((plan) => `<option value="${plan.id}" ${String(_adminNotifPlanFilter) === String(plan.id) ? 'selected' : ''}>${escHtml(plan.name)}</option>`))
    .join('');

  const userCards = users.map((user) => {
    const selected = _adminNotifSelected.has(user.id);
    const ready = Number(user.push_device_count || 0) > 0;
    const deviceSummary = (Array.isArray(user.devices) ? user.devices : []).map((device) => {
      const platform = String(device?.platform || '').trim();
      const platformLabel = platform ? (platform === 'ios' ? 'iPhone' : platform.charAt(0).toUpperCase() + platform.slice(1)) : 'Unknown';
      const deviceName = String(device?.device_name || '').trim();
      const appVersion = String(device?.app_version || '').trim();
      return [platformLabel, deviceName, appVersion ? `v${appVersion}` : ''].filter(Boolean).join(' • ');
    }).filter(Boolean);
    return `
      <label style="display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid ${selected ? 'var(--green)' : 'var(--br)'};border-radius:14px;background:${selected ? '#f3fbf6' : '#fff'};cursor:pointer">
        <input type="checkbox" ${selected ? 'checked' : ''} onchange="_adminNotifToggleUser(${user.id})" style="margin-top:2px;width:16px;height:16px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
            <div style="min-width:0">
              <div style="font-weight:700;color:var(--t1)">${escHtml(user.display_name || '')}</div>
              <div style="font-size:12px;color:var(--t2)">@${escHtml(user.username || '')}</div>
              <div style="font-size:12px;color:var(--t3);word-break:break-all">${escHtml(user.email || '')}</div>
              ${user.plan_name ? `<div style="font-size:11px;color:var(--em);margin-top:6px;font-weight:700">Plan: ${escHtml(user.plan_name)}</div>` : ''}
            </div>
            <span style="font-size:11px;padding:4px 8px;border-radius:999px;background:${ready ? 'var(--green-l)' : 'var(--border-l)'};color:${ready ? 'var(--green)' : 'var(--t3)'};white-space:nowrap">${ready ? `${user.push_device_count} device${user.push_device_count === 1 ? '' : 's'}` : 'No device'}</span>
          </div>
          <div style="font-size:11px;color:var(--t3);margin-top:6px">${user.push_last_seen_at ? `Last seen ${fmtDate(user.push_last_seen_at)}` : 'No app device registered yet'}</div>
          ${deviceSummary.length ? `<div style="display:grid;gap:4px;margin-top:8px">${deviceSummary.map((line) => `<div style="font-size:11px;color:var(--t2);padding:6px 8px;border:1px solid var(--br);border-radius:10px;background:var(--bg2)">${escHtml(line)}</div>`).join('')}</div>` : ''}
        </div>
      </label>`;
  }).join('');

  const resultBox = _adminNotifLastResult
    ? `<div class="card" style="margin-top:16px;background:${_adminNotifLastResult.success ? '#f3fbf6' : '#fff7f5'};border-color:${_adminNotifLastResult.success ? '#b8e0c2' : '#f1c7bf'}">
        <div style="font-size:14px;font-weight:700;color:${_adminNotifLastResult.success ? 'var(--green)' : 'var(--red)'}">${_adminNotifLastResult.success ? 'Notification sent' : 'Notification completed with issues'}</div>
        <div style="font-size:12px;color:var(--t2);margin-top:6px">
          Selected users: ${_adminNotifLastResult.requested_user_count || 0}
          &nbsp;&middot;&nbsp; Users with devices: ${_adminNotifLastResult.delivered_user_count || 0}
          &nbsp;&middot;&nbsp; Device sends: ${_adminNotifLastResult.device_count || 0}
        </div>
        ${_adminNotifLastResult.errors?.length ? `<div style="font-size:12px;color:var(--red);margin-top:8px">${escHtml(_adminNotifLastResult.errors.join(' | '))}</div>` : ''}
      </div>`
    : '';

  document.getElementById('adminContent').innerHTML = `
    <div style="display:grid;grid-template-columns:minmax(280px,1fr) minmax(320px,1.1fr);gap:18px;align-items:start">
      <div class="card">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
          <div>
            <div style="font-size:15px;font-weight:700">Recipients</div>
            <div style="font-size:12px;color:var(--t3)">Only users with registered app devices will receive the push.</div>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-s btn-sm" onclick="_adminNotifToggleVisible(true)">${allVisibleSelected ? 'Visible Selected' : 'Select Visible'}</button>
            <button class="btn btn-s btn-sm" onclick="_adminNotifToggleVisible(false)">Clear Visible</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <select class="fi" id="adminNotifPlanFilter" style="max-width:180px" onchange="_adminNotifPlanFilter=this.value;_adminNotifListScrollTop=0;loadAdminNotifications()">${planOptions}</select>
          <input class="fi" id="adminNotifSearch" placeholder="Search by name, username, or email" value="${escHtml(_adminNotifSearch)}" oninput="_adminNotifSearch=this.value.trim()" onkeydown="if(event.key==='Enter'){_adminNotifSearch=this.value.trim();_adminNotifListScrollTop=0;loadAdminNotifications()}">
          <button class="btn btn-p btn-sm" onclick="_adminNotifSearch=document.getElementById('adminNotifSearch').value.trim();_adminNotifListScrollTop=0;loadAdminNotifications()">Search</button>
        </div>
        <div id="adminNotifRecipientList" style="display:grid;gap:10px;max-height:520px;overflow:auto" onscroll="_adminNotifListScrollTop=this.scrollTop">
          ${userCards || '<div style="text-align:center;color:var(--t3);padding:30px 16px">No users found.</div>'}
        </div>
      </div>
      <div class="card">
        <div style="font-size:15px;font-weight:700;margin-bottom:6px">Compose Notification</div>
        <div style="font-size:12px;color:var(--t3);margin-bottom:14px">Select users on the left, then write the notification title and message you want to send to the app.</div>
        <div style="display:grid;gap:12px">
          <div>
            <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:6px">Title</div>
            <input class="fi" id="adminNotifTitle" maxlength="80" placeholder="e.g. Bill reminder" value="${escHtml(_adminNotifDraftTitle)}" oninput="_adminNotifDraftTitle=this.value">
          </div>
          <div>
            <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:6px">Message</div>
            <textarea class="fi" id="adminNotifMessage" rows="6" maxlength="250" placeholder="Write the notification message here" oninput="_adminNotifDraftMessage=this.value">${escHtml(_adminNotifDraftMessage)}</textarea>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px">
          <div style="padding:12px;border:1px solid var(--br);border-radius:12px;background:var(--bg2)">
            <div style="font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.08em">Selected Users</div>
            <div style="font-size:22px;font-weight:700;margin-top:4px">${selectedUsers.length}</div>
          </div>
          <div style="padding:12px;border:1px solid var(--br);border-radius:12px;background:var(--bg2)">
            <div style="font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.08em">Ready Users</div>
            <div style="font-size:22px;font-weight:700;margin-top:4px">${selectedReadyUsers.length}</div>
          </div>
          <div style="padding:12px;border:1px solid var(--br);border-radius:12px;background:var(--bg2)">
            <div style="font-size:11px;color:var(--t3);text-transform:uppercase;letter-spacing:.08em">Target Devices</div>
            <div style="font-size:22px;font-weight:700;margin-top:4px">${totalDevices}</div>
          </div>
        </div>
          <div style="font-size:12px;color:var(--t3);margin-top:12px">${selectedUsers.length ? selectedUsers.map((user) => escHtml(user.display_name || user.username || user.email || `User ${user.id}`)).join(', ') : 'No users selected yet.'}</div>
          <div class="fa" style="margin-top:16px">
            <button class="btn btn-p" onclick="adminSendNotification()">Send Notification</button>
          </div>
          ${resultBox}
        </div>
      </div>`;
  _adminNotifRestoreUiState();
}

async function adminSendNotification() {
  const title = document.getElementById('adminNotifTitle')?.value?.trim() || '';
  const message = document.getElementById('adminNotifMessage')?.value?.trim() || '';
  const userIds = [..._adminNotifSelected];
  if (!userIds.length) { toast('Select at least one user', 'warning'); return; }
  if (!title) { toast('Notification title is required', 'warning'); return; }
  if (!message) { toast('Notification message is required', 'warning'); return; }
  const result = await api('/api/admin/notifications/send', {
    method: 'POST',
    body: {
      user_ids: userIds,
      title,
      message,
    },
  });
  _adminNotifLastResult = result || null;
  toast(result?.success ? 'Notification sent' : (result?.error || 'Notification finished with issues'), result?.success ? 'success' : 'warning');
  renderAdminNotifications();
}

// â”€â”€ Users â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function loadAdminAiLearning() {
  _adminAiLoadError = '';
  const data = await api(`/api/admin/ai-learning/report?days=${encodeURIComponent(_adminAiDays)}&_ts=${Date.now()}`);
  if (data?.success) {
    _adminAiReport = data?.report || null;
    _adminAiLoadError = '';
  } else {
    _adminAiReport = null;
    _adminAiLoadError = data?.error || 'Failed to load AI learning report';
  }
  renderAdminAiLearning();
}

function _adminAiIntentMeta(intentKey) {
  return ADMIN_AI_INTENTS.find((item) => item.key === intentKey) || { key: intentKey, label: intentKey, description: 'Custom intent', examples: [] };
}

function _adminAiJsString(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n');
}

function _adminAiBuildTrainingPayload(example = {}) {
  const question = String(example.question || '').trim();
  const intent = String(example.intent || '').trim();
  const answer = String(example.answer || '').trim();
  const notes = String(example.notes || '').trim();
  return {
    messages: [
      {
        role: 'system',
        content: "You are Expense Lite AI. Answer finance questions using the user's live financial data. Be concise, factual, and specific.",
      },
      {
        role: 'user',
        content: question,
      },
      {
        role: 'assistant',
        content: answer,
      },
    ],
    metadata: {
      intent: intent || 'custom',
      source: 'admin_ai_learning',
      notes,
    },
  };
}

function showAdminAiTeachModal(normalizedQuestion) {
  const selected = ADMIN_AI_INTENTS[0];
  openModal('Teach AI Intent', `
    <div class="admin-ai-teach-box">
      <label class="fl full">Normalized Question
        <textarea class="fi" id="adminAiTeachQuestion" rows="3">${escHtml(normalizedQuestion || '')}</textarea>
      </label>
      <div class="admin-ai-selected" id="adminAiSelectedIntentBox">
        <div class="admin-ai-intent-title">${escHtml(selected.label)}</div>
        <div class="admin-ai-intent-key">${escHtml(selected.key)}</div>
        <div class="admin-ai-intent-desc">${escHtml(selected.description)}</div>
        <div class="admin-ai-intent-ex">${escHtml((selected.examples || []).join(' | '))}</div>
      </div>
      <div class="admin-ai-directory">
        ${ADMIN_AI_INTENTS.map((intent, idx) => `<button type="button" class="admin-ai-intent-pick ${idx===0 ? 'active' : ''}" data-intent="${escHtml(intent.key)}" onclick="adminAiSelectIntent('${escHtml(intent.key)}', this)">${escHtml(intent.label)}</button>`).join('')}
      </div>
      <input type="hidden" id="adminAiTeachIntent" value="${escHtml(selected.key)}">
      <div class="fa" style="margin-top:16px">
        <button class="btn btn-p" onclick="adminAiTeachIntent()">Save Mapping</button>
      </div>
    </div>`);
}

function adminAiSelectIntent(intentKey, buttonEl) {
  const meta = _adminAiIntentMeta(intentKey);
  const hidden = document.getElementById('adminAiTeachIntent');
  if (hidden) hidden.value = meta.key;
  const box = document.getElementById('adminAiSelectedIntentBox');
  if (box) {
    box.innerHTML = `
      <div class="admin-ai-intent-title">${escHtml(meta.label)}</div>
      <div class="admin-ai-intent-key">${escHtml(meta.key)}</div>
      <div class="admin-ai-intent-desc">${escHtml(meta.description)}</div>
      <div class="admin-ai-intent-ex">${escHtml((meta.examples || []).join(' | '))}</div>`;
  }
  document.querySelectorAll('.admin-ai-intent-pick').forEach((node) => node.classList.remove('active'));
  if (buttonEl) buttonEl.classList.add('active');
}

async function adminAiTeachIntent() {
  const normalizedQuestion = document.getElementById('adminAiTeachQuestion')?.value?.trim().toLowerCase() || '';
  const detectedIntent = document.getElementById('adminAiTeachIntent')?.value?.trim() || '';
  if (!normalizedQuestion) { toast('Normalized question is required', 'warning'); return; }
  if (!detectedIntent) { toast('Choose an intent first', 'warning'); return; }
  const result = await api('/api/admin/ai-learning/teach', {
    method: 'POST',
    body: {
      normalized_question: normalizedQuestion,
      detected_intent: detectedIntent,
    },
  });
  if (result?.success) {
    closeModal();
    toast(`Intent mapping saved (${Number(result.updated_count || 0)} rows updated)`, 'success');
    await loadAdminAiLearning();
  } else {
    toast(result?.error || 'Failed to save mapping', 'error');
  }
}

function showAdminAiTrainingModal(question, suggestedIntent = '', answer = '') {
  const suggestedMeta = _adminAiIntentMeta(suggestedIntent || ADMIN_AI_INTENTS[0]?.key || 'custom');
  _adminAiTrainingDraft = {
    question: String(question || '').trim(),
    intent: suggestedMeta.key,
    answer: String(answer || '').trim(),
    notes: '',
  };
  const payloadPreview = escHtml(JSON.stringify(_adminAiBuildTrainingPayload(_adminAiTrainingDraft), null, 2));
  openModal('Train AI From JSON', `
    <div class="admin-ai-teach-box">
      <div style="font-size:12px;color:var(--t3);margin-bottom:12px">Use a real user question, attach the target intent and ideal answer, then either send this JSON directly into Expense Lite AI memory or export it for your external model pipeline.</div>
      <label class="fl full">User Question
        <textarea class="fi" id="adminAiTrainQuestion" rows="3" oninput="adminAiRefreshTrainingPreview()">${escHtml(_adminAiTrainingDraft.question)}</textarea>
      </label>
      <div class="admin-ai-selected" id="adminAiTrainingIntentBox">
        <div class="admin-ai-intent-title">${escHtml(suggestedMeta.label)}</div>
        <div class="admin-ai-intent-key">${escHtml(suggestedMeta.key)}</div>
        <div class="admin-ai-intent-desc">${escHtml(suggestedMeta.description)}</div>
        <div class="admin-ai-intent-ex">${escHtml((suggestedMeta.examples || []).join(' | '))}</div>
      </div>
      <div class="admin-ai-directory">
        ${ADMIN_AI_INTENTS.map((intent) => `<button type="button" class="admin-ai-intent-pick ${intent.key===suggestedMeta.key ? 'active' : ''}" data-intent="${escHtml(intent.key)}" onclick="adminAiSelectTrainingIntent('${escHtml(intent.key)}', this)">${escHtml(intent.label)}</button>`).join('')}
      </div>
      <input type="hidden" id="adminAiTrainIntent" value="${escHtml(suggestedMeta.key)}">
      <label class="fl full">Ideal Assistant Answer
        <textarea class="fi" id="adminAiTrainAnswer" rows="6" placeholder="Write the exact answer you want your AI model to learn." oninput="adminAiRefreshTrainingPreview()">${escHtml(_adminAiTrainingDraft.answer)}</textarea>
      </label>
      <label class="fl full">Notes (optional)
        <input class="fi" id="adminAiTrainNotes" type="text" placeholder="e.g. finance summary / today total / fallback repair" oninput="adminAiRefreshTrainingPreview()">
      </label>
      <div>
        <div class="admin-ai-test-label" style="margin-bottom:8px">Training JSON Preview</div>
        <pre id="adminAiTrainingPreview" class="admin-ai-test-answer" style="white-space:pre-wrap;background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:12px">${payloadPreview}</pre>
      </div>
      <div class="fa" style="margin-top:16px">
        <button class="btn btn-p" onclick="adminAiSendTrainingExample()">Send To AI Memory</button>
        <button class="btn btn-p" onclick="adminAiCopyTrainingExample()">Copy JSONL</button>
        <button class="btn btn-s" onclick="adminAiDownloadTrainingExample()">Download JSONL</button>
      </div>
    </div>`);
}

function adminAiSelectTrainingIntent(intentKey, buttonEl) {
  const meta = _adminAiIntentMeta(intentKey);
  const hidden = document.getElementById('adminAiTrainIntent');
  if (hidden) hidden.value = meta.key;
  const box = document.getElementById('adminAiTrainingIntentBox');
  if (box) {
    box.innerHTML = `
      <div class="admin-ai-intent-title">${escHtml(meta.label)}</div>
      <div class="admin-ai-intent-key">${escHtml(meta.key)}</div>
      <div class="admin-ai-intent-desc">${escHtml(meta.description)}</div>
      <div class="admin-ai-intent-ex">${escHtml((meta.examples || []).join(' | '))}</div>`;
  }
  document.querySelectorAll('.admin-ai-intent-pick').forEach((node) => node.classList.remove('active'));
  if (buttonEl) buttonEl.classList.add('active');
  adminAiRefreshTrainingPreview();
}

function adminAiRefreshTrainingPreview() {
  const draft = {
    question: document.getElementById('adminAiTrainQuestion')?.value?.trim() || '',
    intent: document.getElementById('adminAiTrainIntent')?.value?.trim() || '',
    answer: document.getElementById('adminAiTrainAnswer')?.value?.trim() || '',
    notes: document.getElementById('adminAiTrainNotes')?.value?.trim() || '',
  };
  _adminAiTrainingDraft = draft;
  const preview = document.getElementById('adminAiTrainingPreview');
  if (preview) preview.textContent = JSON.stringify(_adminAiBuildTrainingPayload(draft), null, 2);
}

async function adminAiCopyTrainingExample() {
  adminAiRefreshTrainingPreview();
  if (!_adminAiTrainingDraft?.question) { toast('User question is required', 'warning'); return; }
  if (!_adminAiTrainingDraft?.answer) { toast('Ideal answer is required', 'warning'); return; }
  const jsonl = `${JSON.stringify(_adminAiBuildTrainingPayload(_adminAiTrainingDraft))}\n`;
  await navigator.clipboard.writeText(jsonl);
  toast('Training JSONL copied', 'success');
}

function adminAiDownloadTrainingExample() {
  adminAiRefreshTrainingPreview();
  if (!_adminAiTrainingDraft?.question) { toast('User question is required', 'warning'); return; }
  if (!_adminAiTrainingDraft?.answer) { toast('Ideal answer is required', 'warning'); return; }
  const jsonl = `${JSON.stringify(_adminAiBuildTrainingPayload(_adminAiTrainingDraft))}\n`;
  const blob = new Blob([jsonl], { type: 'application/jsonl;charset=utf-8' });
  const link = document.createElement('a');
  const safeIntent = String(_adminAiTrainingDraft.intent || 'custom').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
  link.href = URL.createObjectURL(blob);
  link.download = `ai-training-${safeIntent || 'example'}.jsonl`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
  toast('Training JSONL downloaded', 'success');
}

async function adminAiSendTrainingExample() {
  adminAiRefreshTrainingPreview();
  if (!_adminAiTrainingDraft?.question) { toast('User question is required', 'warning'); return; }
  if (!_adminAiTrainingDraft?.answer) { toast('Ideal answer is required', 'warning'); return; }
  try {
    const result = await api('/api/admin/ai-learning/training-example', {
      method: 'POST',
      body: {
        question: _adminAiTrainingDraft.question,
        normalized_question: (_adminAiTrainingDraft.question || '').trim().toLowerCase(),
        detected_intent: _adminAiTrainingDraft.intent || '',
        ideal_answer: _adminAiTrainingDraft.answer,
        notes: _adminAiTrainingDraft.notes || '',
        training_payload: _adminAiBuildTrainingPayload(_adminAiTrainingDraft),
      },
    });
    if (result?.success) {
      closeModal();
      toast('Training saved. Future exact matches will use this answer.', 'success');
      if (_adminAiTestResult?.question && String(_adminAiTestResult.question || '').trim().toLowerCase() === String(_adminAiTrainingDraft.question || '').trim().toLowerCase()) {
        _adminAiTestResult = {
          success: true,
          question: _adminAiTrainingDraft.question,
          normalized_question: (_adminAiTrainingDraft.question || '').trim().toLowerCase(),
          answer: _adminAiTrainingDraft.answer,
          ai_meta: {
            detected_intent: _adminAiTrainingDraft.intent || 'trained_answer',
            detected_confidence: 1,
            resolved_intent: _adminAiTrainingDraft.intent || 'trained_answer',
            resolved_confidence: 1,
            resolution_method: 'admin_training_store',
            learned_match: null,
            answer_type: 'admin_trained_answer',
          },
        };
      }
      await loadAdminAiLearning();
      return;
    }
    const errorMessage = String(result?.error || '').trim();
    if (result?.status === 404 || /server may need a restart/i.test(errorMessage)) {
      toast('Training save route is not active yet. Restart the server, then try again.', 'warning');
      return;
    }
    toast(errorMessage || 'Failed to save training example', 'error');
  } catch (err) {
    toast(err?.message || 'Failed to save training example', 'error');
  }
}

async function adminAiRunTest() {
  const question = document.getElementById('adminAiTestQuestion')?.value?.trim() || '';
  if (!question) { toast('Question is required', 'warning'); return; }
  try {
    _adminAiTestError = '';
    const result = await api('/api/admin/ai-learning/test', {
      method: 'POST',
      body: { question },
    });
    if (result?.success) {
      _adminAiTestResult = result;
      _adminAiTestError = '';
      toast('AI test complete', 'success');
      renderAdminAiLearning();
      return;
    }
    _adminAiTestResult = null;
    _adminAiTestError = result?.error || 'Failed to test question';
    toast(_adminAiTestError, 'error');
    renderAdminAiLearning();
  } catch (err) {
    _adminAiTestResult = null;
    _adminAiTestError = err?.message || 'Failed to test question';
    toast(_adminAiTestError, 'error');
    renderAdminAiLearning();
  }
}

let _adminUsersData = [];
let _adminUserFilter = 'all'; // 'all' | 'active' | 'deleted'
let _adminUserSearch = '';
let _adminSocietiesData = [];
let _adminSocietySearch = '';

async function loadAdminUsers() {
  const data = await api('/api/admin/users');
  _adminUsersData = data?.users || [];
  _adminUserFilter = 'all';
  _adminUserSearch = '';
  _renderAdminUsersPage();
}

function _adminUserHandleSearchInput(input) {
  _adminUserSearch = String(input?.value || '');
  const start = Number(input?.selectionStart ?? _adminUserSearch.length);
  const end = Number(input?.selectionEnd ?? start);
  _renderAdminUsersPage();
  const nextInput = document.getElementById('adminUserSearch');
  if (!nextInput) return;
  nextInput.focus();
  try {
    nextInput.setSelectionRange(start, end);
  } catch (_) {}
}

async function loadAdminSocieties() {
  const data = await api('/api/admin/societies');
  _adminSocietiesData = Array.isArray(data?.societies) ? data.societies : [];
  _adminSocietySearch = '';
  renderAdminSocieties();
}

async function adminToggleSocietyMapPermission(societyId, checked) {
  try {
    await api(`/api/admin/societies/${Number(societyId)}`, {
      method: 'PUT',
      body: { show_map_in_portal: !!checked },
    });
    const target = _adminSocietiesData.find((item) => Number(item.id) === Number(societyId));
    if (target) target.show_map_in_portal = !!checked;
    renderAdminSocieties();
    toast('Society map permission updated', 'success');
  } catch (err) {
    toast(err?.message || 'Could not update society map permission.', 'error');
    await loadAdminSocieties();
  }
}

async function adminCreateUser() {
  const username = document.getElementById('acuUsername').value.trim().toLowerCase();
  const email = document.getElementById('acuEmail').value.trim().toLowerCase();
  const display_name = document.getElementById('acuName').value.trim();
  const mobile = document.getElementById('acuMobile').value.trim();
  const password = document.getElementById('acuPassword').value;
  const role = document.querySelector('input[name="acuRole"]:checked')?.value || 'user';
  const is_active = document.getElementById('acuActive').checked ? 1 : 0;

  if (!username || !email || !display_name || !password) {
    toast('Username, email, name, and password are required', 'warning');
    return;
  }
  if (password.length < 6) {
    toast('Password min 6 chars', 'warning');
    return;
  }

  const r = await api('/api/admin/users', {
    method: 'POST',
    body: { username, email, display_name, mobile: mobile || null, password, role, is_active },
  });
  if (!r?.success) {
    toast(r?.error || 'Failed to create user', 'error');
    return;
  }
  toast('User created', 'success');
  closeModal();
  await loadAdminUsers();
}

async function adminUpdateUser(id, data) {
  const r = await api(`/api/admin/users/${id}`, { method: 'PUT', body: data });
  if (r?.success) toast('Updated', 'success');
  else toast(r?.error || 'Failed', 'error');
  await loadAdminUsers();
}

async function adminSaveUser(id) {
  const name = document.getElementById('auName').value.trim();
  const mobile = document.getElementById('auMobile').value.trim();
  const isActive = document.getElementById('auActive').checked;
  const pwd = document.getElementById('auPwd').value;
  if (!name) { toast('Name required', 'warning'); return; }
  const r = await api(`/api/admin/users/${id}`, { method: 'PUT', body: { display_name: name, mobile: mobile || null, is_active: isActive ? 1 : 0 } });
  if (!r?.success) { toast(r?.error || 'Update failed', 'error'); return; }
  if (pwd) {
    if (pwd.length < 6) { toast('Password min 6 chars', 'warning'); return; }
    const rp = await api(`/api/admin/users/${id}/set-password`, { method: 'POST', body: { password: pwd } });
    if (!rp?.success) { toast(rp?.error || 'Password update failed', 'error'); return; }
    toast('User & password updated', 'success');
  } else {
    toast('User updated', 'success');
  }
  closeModal();
  await loadAdminUsers();
}

async function adminDeleteUser(id) {
  if (!await confirmDialog('Soft delete this user? They will be unable to log in, but their data will remain in the database.')) return;
  const r = await api(`/api/admin/users/${id}`, { method: 'DELETE' });
  if (r?.success) {
    toast('User deleted', 'success');
    closeModal();
    await loadAdminUsers();
  } else {
    toast(r?.error || 'Delete failed', 'error');
  }
}

async function adminRestoreUser(id) {
  const r = await api(`/api/admin/users/${id}/restore`, { method: 'POST' });
  if (r?.success) {
    toast('User restored', 'success');
    closeModal();
    await loadAdminUsers();
  } else {
    toast(r?.error || 'Restore failed', 'error');
  }
}

// â”€â”€ Plans â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function adminImpersonateUser(id, displayName) {
  if (!await confirmDialog(`Log in as ${displayName || 'this user'}? You can return to your admin account from the banner after the switch.`)) return;
  const result = await api(`/api/admin/users/${id}/impersonate`, { method: 'POST' });
  if (!result?.success) {
    toast(result?.error || 'Could not impersonate this user', 'error');
    return;
  }
  window.location.href = result.redirect || '/';
}

async function adminDuplicatePlan(planId) {
  const data = await api('/api/admin/plans');
  const plan = data?.plans?.find((item) => String(item.id) === String(planId));
  if (!plan) { toast('Plan not found', 'error'); return; }
  const body = {
    name: `${plan.name || 'Plan'} Copy`,
    description: cleanMojibakeText(plan.description || ''),
    price_monthly: Number(plan.price_monthly || 0),
    price_yearly: Number(plan.price_yearly || 0),
    is_free: plan.is_free ? 1 : 0,
    is_active: plan.is_active ? 1 : 0,
    auto_assign_on_signup: 0,
    allow_live_split_friend_delete: plan.allow_live_split_friend_delete ? 1 : 0,
    live_split_nudge_enabled: plan.live_split_nudge_enabled ? 1 : 0,
    live_split_nudge_limit: plan.live_split_nudge_limit != null ? Number(plan.live_split_nudge_limit) : 0,
    live_split_nudge_limit_period: plan.live_split_nudge_limit_period || 'day',
    live_split_nudge_same_friend_daily_limit: plan.live_split_nudge_same_friend_daily_limit != null ? Number(plan.live_split_nudge_same_friend_daily_limit) : 1,
    live_split_wa_enabled: plan.live_split_wa_enabled ? 1 : 0,
    live_split_wa_limit: plan.live_split_wa_limit != null ? Number(plan.live_split_wa_limit) : 0,
    live_split_wa_limit_period: plan.live_split_wa_limit_period || 'month',
    live_split_wa_same_friend_daily_limit: plan.live_split_wa_same_friend_daily_limit != null ? Number(plan.live_split_wa_same_friend_daily_limit) : 1,
    ai_query_limit: plan.ai_query_limit != null ? Number(plan.ai_query_limit) : -1,
    ai_lookup_mode: plan.ai_lookup_mode || 'both',
    voice_ai_enabled: plan.voice_ai_enabled ? 1 : 0,
    voice_ai_limit: plan.voice_ai_limit != null ? Number(plan.voice_ai_limit) : 0,
    voice_ai_limit_period: plan.voice_ai_limit_period || 'day',
    pages: Array.isArray(plan.pages) ? plan.pages : [],
  };
  const r = await api('/api/admin/plans', { method: 'POST', body });
  if (r?.success || r?.id) {
    toast('Plan duplicated', 'success');
    await loadAdminPlans();
    return;
  }
  toast(r?.error || 'Could not duplicate plan', 'error');
}

async function showPlanModal(planId) {
  const data = await api('/api/admin/plans');
  const plan = planId ? data?.plans?.find(p => p.id === planId) : null;
  const pageCheckboxes = ALL_PAGES.map(pg =>
      `<label class="plan-page-tile ${plan?.pages?.includes(pg.key)?'checked':''}">
        <input type="checkbox" class="plan-page-cb" value="${pg.key}" ${plan?.pages?.includes(pg.key)?'checked':''} onchange="this.closest('.plan-page-tile')?.classList.toggle('checked', this.checked)">
        <span>${pg.label}</span>
      </label>`
  ).join('');
  const aiLimitVal = plan?.ai_query_limit != null ? plan.ai_query_limit : -1;
  const aiLookupModeVal = AI_LOOKUP_MODE_OPTIONS.find((opt) => opt.key === plan?.ai_lookup_mode)?.key || 'both';
  const liveSplitDeleteVal = !!plan?.allow_live_split_friend_delete;
  const liveSplitNudgeEnabledVal = !!plan?.live_split_nudge_enabled;
  const liveSplitNudgeLimitVal = plan?.live_split_nudge_limit != null ? Number(plan.live_split_nudge_limit) : 0;
  const liveSplitNudgePeriodVal = ['day', 'week', 'month', 'year'].includes(String(plan?.live_split_nudge_limit_period || '').toLowerCase()) ? String(plan.live_split_nudge_limit_period).toLowerCase() : 'day';
  const liveSplitSameFriendDailyLimitVal = plan?.live_split_nudge_same_friend_daily_limit != null ? Number(plan.live_split_nudge_same_friend_daily_limit) : 1;
  const voiceEnabledVal = !!plan?.voice_ai_enabled;
  const voiceLimitVal = plan?.voice_ai_limit != null ? Number(plan.voice_ai_limit) : 0;
  const voicePeriodVal = ['day', 'week', 'month', 'year'].includes(String(plan?.voice_ai_limit_period || '').toLowerCase()) ? String(plan.voice_ai_limit_period).toLowerCase() : 'day';
  window.__modalClassName = 'modal-wide plan-editor-modal';
  openModal(plan ? `Edit Plan: ${plan.name}` : 'New Plan', `
    <div class="plan-modal-shell">
      <div class="plan-modal-card">
        <div class="plan-modal-card-title">Plan Basics</div>
        <div class="fg">
          <label class="fl full">Plan Name *<input class="fi" id="pName" value="${plan?.name||''}" placeholder="Pro, Premium, Family..."></label>
          <label class="fl full">Description<input class="fi" id="pDesc" value="${plan?.description||''}" placeholder="Short value proposition for this plan"></label>
          <label class="fl">Monthly Price (&#8377;)<input class="fi" type="number" step="0.01" id="pMonthly" value="${plan?.price_monthly||0}"></label>
          <label class="fl">Yearly Price (&#8377;)<input class="fi" type="number" step="0.01" id="pYearly" value="${plan?.price_yearly||0}"></label>
        </div>
      </div>

      <div class="plan-modal-card">
        <div class="plan-modal-card-title">AI Access</div>
        <label class="fl full">AI Queries per day
          <div class="plan-ai-limit-row">
            <input class="fi" type="number" id="pAiLimit" value="${aiLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateAiLimitHint(this.value)">
            <span id="pAiLimitHint" class="plan-ai-limit-badge">${aiLimitVal===-1?'Unlimited':aiLimitVal===0?'No AI access':aiLimitVal+' queries/day'}</span>
          </div>
          <div class="plan-field-help">-1 = Unlimited &middot; 0 = Disable AI &middot; Any positive number = daily cap</div>
        </label>
        <div class="plan-mode-group">
          <div class="plan-mode-label">AI Lookup mode</div>
          <input type="hidden" id="pAiMode" value="${aiLookupModeVal}">
          <div class="plan-mode-grid">
            ${AI_LOOKUP_MODE_OPTIONS.map((opt) => `
              <button type="button" data-mode="${opt.key}" class="plan-mode-chip ${aiLookupModeVal===opt.key?'active':''}" onclick="setPlanAiMode('${opt.key}')">${opt.label}</button>
            `).join('')}
          </div>
          <div class="plan-field-help">Choose whether this plan sees Offline AI, Online AI, both, or neither.</div>
        </div>
            <label class="fl full">Same friend same day nudge cap
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLiveSplitSameFriendDailyLimit" value="${liveSplitSameFriendDailyLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateLiveSplitNudgeHint()">
                <span id="pLiveSplitSameFriendDailyHint" class="plan-ai-limit-badge"></span>
              </div>
              <div class="plan-field-help">1 = once per friend per day Â· -1 = unlimited repeats to the same friend in one day</div>
            </label>
          </div>
        </div>
        <div class="plan-mode-group" style="margin-top:16px">
          <div class="plan-mode-label">Live Split Nudges</div>
          <div class="plan-toggle-grid" style="margin-bottom:12px">
            <label class="plan-toggle-tile ${liveSplitNudgeEnabledVal?'checked':''}">
              <input type="checkbox" id="pLiveSplitNudgeEnabled" ${liveSplitNudgeEnabledVal?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked);_toggleLiveSplitNudgeFields()">
              <span class="plan-toggle-title">Enable Live Split nudges</span>
              <span class="plan-toggle-sub">Allow sending reminder / balance update nudges in Live Split</span>
            </label>
          </div>
          <div id="pLiveSplitNudgeFields" style="${liveSplitNudgeEnabledVal ? '' : 'opacity:.6'}">
            <label class="fl full">Live Split nudge usage limit
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLiveSplitNudgeLimit" value="${liveSplitNudgeLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateLiveSplitNudgeHint()">
                <select class="fi" id="pLiveSplitNudgePeriod" style="max-width:180px" onchange="_updateLiveSplitNudgeHint()">
                  <option value="day" ${liveSplitNudgePeriodVal==='day'?'selected':''}>Per day</option>
                  <option value="week" ${liveSplitNudgePeriodVal==='week'?'selected':''}>Per week</option>
                  <option value="month" ${liveSplitNudgePeriodVal==='month'?'selected':''}>Per month</option>
                  <option value="year" ${liveSplitNudgePeriodVal==='year'?'selected':''}>Per year</option>
                </select>
                <span id="pLiveSplitNudgeHint" class="plan-ai-limit-badge"></span>
              </div>
              <div class="plan-field-help">-1 = Unlimited · 0 = No nudge access · Positive number = cap for the selected time period</div>
            </label>
          </div>
        </div>
        <div class="plan-mode-group" style="margin-top:16px">
          <div class="plan-mode-label">Voice AI</div>
          <div class="plan-toggle-grid" style="margin-bottom:12px">
            <label class="plan-toggle-tile ${voiceEnabledVal?'checked':''}">
              <input type="checkbox" id="pVoiceEnabled" ${voiceEnabledVal?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked);_toggleVoicePlanFields()">
              <span class="plan-toggle-title">Enable Voice AI</span>
              <span class="plan-toggle-sub">Allow voice-based expense and live split insertion</span>
            </label>
          </div>
          <div id="pVoiceFields" style="${voiceEnabledVal ? '' : 'opacity:.6'}">
            <label class="fl full">Voice AI usage limit
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pVoiceLimit" value="${voiceLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateVoiceLimitHint()">
                <select class="fi" id="pVoicePeriod" style="max-width:180px" onchange="_updateVoiceLimitHint()">
                  <option value="day" ${voicePeriodVal==='day'?'selected':''}>Per day</option>
                  <option value="week" ${voicePeriodVal==='week'?'selected':''}>Per week</option>
                  <option value="month" ${voicePeriodVal==='month'?'selected':''}>Per month</option>
                  <option value="year" ${voicePeriodVal==='year'?'selected':''}>Per year</option>
                </select>
                <span id="pVoiceLimitHint" class="plan-ai-limit-badge"></span>
              </div>
              <div class="plan-field-help">-1 = Unlimited · 0 = No voice usage · Positive number = cap for the selected time period</div>
            </label>
          </div>
        </div>
      </div>

      <div class="plan-modal-card">
        <div class="plan-modal-card-title">Plan Behavior</div>
        <div class="plan-toggle-grid">
          <label class="plan-toggle-tile ${plan?.is_free?'checked':''}">
            <input type="checkbox" id="pFree" ${plan?.is_free?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
            <span class="plan-toggle-title">Free plan</span>
            <span class="plan-toggle-sub">Available to all users</span>
          </label>
          <label class="plan-toggle-tile ${(plan===null||plan?.is_active)?'checked':''}">
            <input type="checkbox" id="pActive" ${(plan===null||plan?.is_active)?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
            <span class="plan-toggle-title">Active</span>
            <span class="plan-toggle-sub">Plan can be assigned now</span>
          </label>
          <label class="plan-toggle-tile ${plan?.auto_assign_on_signup?'checked':''}">
            <input type="checkbox" id="pSignupDefault" ${plan?.auto_assign_on_signup?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
            <span class="plan-toggle-title">Auto assign on signup</span>
            <span class="plan-toggle-sub">New users get this by default</span>
          </label>
          <label class="plan-toggle-tile ${liveSplitDeleteVal?'checked':''}">
            <input type="checkbox" id="pLiveSplitDeleteFriend" ${liveSplitDeleteVal?'checked':''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
            <span class="plan-toggle-title">Allow deleting Live Split friends</span>
            <span class="plan-toggle-sub">Users on this plan can remove Live Split friend summaries</span>
          </label>
        </div>
      </div>

      <div class="plan-modal-card">
        <div class="plan-section-head">
          <div>
            <div class="plan-modal-card-title" style="margin-bottom:2px">Pages Included</div>
            <div class="plan-field-help">Pick the app areas this plan unlocks.</div>
          </div>
        </div>
        <div class="plan-pages-grid">${pageCheckboxes}</div>
      </div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="adminSavePlan(${planId||'null'})">Save Plan</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  window.__modalClassName = '';
  _updateLiveSplitNudgeHint();
  _updateVoiceLimitHint();
}

async function showPlanModal(planId) {
  const data = await api('/api/admin/plans');
  const plan = planId ? data?.plans?.find((p) => p.id === planId) : null;
  const pageCheckboxes = ALL_PAGES.map((pg) =>
    `<label class="plan-page-tile ${plan?.pages?.includes(pg.key) ? 'checked' : ''}">
      <input type="checkbox" class="plan-page-cb" value="${pg.key}" ${plan?.pages?.includes(pg.key) ? 'checked' : ''} onchange="this.closest('.plan-page-tile')?.classList.toggle('checked', this.checked)">
      <span>${pg.label}</span>
    </label>`
  ).join('');
  const aiLimitVal = plan?.ai_query_limit != null ? plan.ai_query_limit : -1;
  const aiLookupModeVal = AI_LOOKUP_MODE_OPTIONS.find((opt) => opt.key === plan?.ai_lookup_mode)?.key || 'both';
  const liveSplitDeleteVal = !!plan?.allow_live_split_friend_delete;
  const liveSplitNudgeEnabledVal = !!plan?.live_split_nudge_enabled;
  const liveSplitNudgeLimitVal = plan?.live_split_nudge_limit != null ? Number(plan.live_split_nudge_limit) : 0;
  const liveSplitNudgePeriodVal = ['day', 'week', 'month', 'year'].includes(String(plan?.live_split_nudge_limit_period || '').toLowerCase())
    ? String(plan.live_split_nudge_limit_period).toLowerCase()
    : 'day';
  const liveSplitSameFriendDailyLimitVal = plan?.live_split_nudge_same_friend_daily_limit != null
    ? Number(plan.live_split_nudge_same_friend_daily_limit)
    : 1;
  const voiceEnabledVal = !!plan?.voice_ai_enabled;
  const voiceLimitVal = plan?.voice_ai_limit != null ? Number(plan.voice_ai_limit) : 0;
  const voicePeriodVal = ['day', 'week', 'month', 'year'].includes(String(plan?.voice_ai_limit_period || '').toLowerCase())
    ? String(plan.voice_ai_limit_period).toLowerCase()
    : 'day';
  window.__modalClassName = 'modal-wide plan-editor-modal';
  openModal(plan ? `Edit plan · ${plan.name}` : 'New plan', `
    <div class="plan-modal-shell plan-modal-shell-reference">
      <div class="plan-modal-card plan-modal-card-basics">
        <div class="plan-modal-card-title">Plan Basics</div>
        <div class="fg">
          <label class="fl">Plan Name<input class="fi" id="pName" value="${plan?.name || ''}" placeholder="Pro, Premium, Family..."></label>
          <label class="fl">Description<input class="fi" id="pDesc" value="${plan?.description || ''}" placeholder="Short value proposition..."></label>
          <label class="fl">Monthly Price (&#8377;)<input class="fi" type="number" step="0.01" id="pMonthly" value="${plan?.price_monthly || 0}"></label>
          <label class="fl">Yearly Price (&#8377;)<input class="fi" type="number" step="0.01" id="pYearly" value="${plan?.price_yearly || 0}"></label>
        </div>
      </div>

      <div class="plan-modal-grid-2">
        <div class="plan-modal-card plan-modal-card-compact">
          <div class="plan-modal-card-title">AI Access</div>
          <label class="fl full">Queries per day
            <div class="plan-ai-limit-row">
              <input class="fi" type="number" id="pAiLimit" value="${aiLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateAiLimitHint(this.value)">
              <span id="pAiLimitHint" class="plan-ai-limit-badge">${aiLimitVal === -1 ? 'Unlimited' : aiLimitVal === 0 ? 'No AI access' : `${aiLimitVal}/day`}</span>
            </div>
            <div class="plan-field-help">-1 = Unlimited &middot; 0 = Disabled</div>
          </label>
          <div class="plan-mode-group">
            <div class="plan-mode-label">Lookup mode</div>
            <input type="hidden" id="pAiMode" value="${aiLookupModeVal}">
            <div class="plan-mode-grid">
              ${AI_LOOKUP_MODE_OPTIONS.map((opt) => `
                <button type="button" data-mode="${opt.key}" class="plan-mode-chip ${aiLookupModeVal === opt.key ? 'active' : ''}" onclick="setPlanAiMode('${opt.key}')">${opt.label.replace(' only', '')}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="plan-modal-card plan-modal-card-compact">
          <div class="plan-modal-card-title">Voice AI</div>
          <div class="plan-toggle-grid plan-toggle-grid-single" style="margin-bottom:10px">
            <label class="plan-toggle-tile plan-toggle-switch ${voiceEnabledVal ? 'checked' : ''}">
              <input type="checkbox" id="pVoiceEnabled" ${voiceEnabledVal ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked);_toggleVoicePlanFields()">
              <span class="plan-toggle-copy">
                <span class="plan-toggle-title">Enable voice AI</span>
                <span class="plan-toggle-sub">Voice-based expense &amp; split insertion</span>
              </span>
            </label>
          </div>
          <div id="pVoiceFields" style="${voiceEnabledVal ? '' : 'opacity:.6'}">
            <label class="fl full">Usage limit
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pVoiceLimit" value="${voiceLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateVoiceLimitHint()">
                <select class="fi" id="pVoicePeriod" style="max-width:140px" onchange="_updateVoiceLimitHint()">
                  <option value="day" ${voicePeriodVal === 'day' ? 'selected' : ''}>Per day</option>
                  <option value="week" ${voicePeriodVal === 'week' ? 'selected' : ''}>Per week</option>
                  <option value="month" ${voicePeriodVal === 'month' ? 'selected' : ''}>Per month</option>
                  <option value="year" ${voicePeriodVal === 'year' ? 'selected' : ''}>Per year</option>
                </select>
                <span id="pVoiceLimitHint" class="plan-ai-limit-badge"></span>
              </div>
              <div class="plan-field-help">-1 = Unlimited &middot; 0 = No usage</div>
            </label>
          </div>
        </div>

        <div class="plan-modal-card plan-modal-card-compact">
          <div class="plan-modal-card-title">Live Split Nudges</div>
          <div class="plan-toggle-grid plan-toggle-grid-single" style="margin-bottom:10px">
            <label class="plan-toggle-tile plan-toggle-switch ${liveSplitNudgeEnabledVal ? 'checked' : ''}">
              <input type="checkbox" id="pLiveSplitNudgeEnabled" ${liveSplitNudgeEnabledVal ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked);_toggleLiveSplitNudgeFields()">
              <span class="plan-toggle-copy">
                <span class="plan-toggle-title">Enable nudges</span>
                <span class="plan-toggle-sub">Balance reminders in Live Split</span>
              </span>
            </label>
          </div>
          <div id="pLiveSplitNudgeFields" style="${liveSplitNudgeEnabledVal ? '' : 'opacity:.6'}">
            <label class="fl full">Usage limit
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLiveSplitNudgeLimit" value="${liveSplitNudgeLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateLiveSplitNudgeHint()">
                <select class="fi" id="pLiveSplitNudgePeriod" style="max-width:140px" onchange="_updateLiveSplitNudgeHint()">
                  <option value="day" ${liveSplitNudgePeriodVal === 'day' ? 'selected' : ''}>Per day</option>
                  <option value="week" ${liveSplitNudgePeriodVal === 'week' ? 'selected' : ''}>Per week</option>
                  <option value="month" ${liveSplitNudgePeriodVal === 'month' ? 'selected' : ''}>Per month</option>
                  <option value="year" ${liveSplitNudgePeriodVal === 'year' ? 'selected' : ''}>Per year</option>
                </select>
                <span id="pLiveSplitNudgeHint" class="plan-ai-limit-badge"></span>
              </div>
            </label>
            <label class="fl full">Same friend / day cap
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLiveSplitSameFriendDailyLimit" value="${liveSplitSameFriendDailyLimitVal}" min="-1" step="1" style="flex:1" oninput="_updateLiveSplitNudgeHint()">
                <span id="pLiveSplitSameFriendDailyHint" class="plan-ai-limit-badge"></span>
              </div>
            </label>
          </div>
        </div>

        ${planWhatsAppCardHtml(plan)}

        <div class="plan-modal-card plan-modal-card-compact">
          <div class="plan-modal-card-title">Plan Behavior</div>
          <div class="plan-toggle-grid plan-toggle-grid-behavior">
            <label class="plan-toggle-tile plan-toggle-pill ${plan?.is_free ? 'checked' : ''}">
              <input type="checkbox" id="pFree" ${plan?.is_free ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
              <span class="plan-toggle-title">Free plan</span>
            </label>
            <label class="plan-toggle-tile plan-toggle-pill ${(plan === null || plan?.is_active) ? 'checked' : ''}">
              <input type="checkbox" id="pActive" ${(plan === null || plan?.is_active) ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
              <span class="plan-toggle-title">Active</span>
            </label>
            <label class="plan-toggle-tile plan-toggle-pill ${plan?.auto_assign_on_signup ? 'checked' : ''}">
              <input type="checkbox" id="pSignupDefault" ${plan?.auto_assign_on_signup ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
              <span class="plan-toggle-title">Auto assign</span>
            </label>
            <label class="plan-toggle-tile plan-toggle-pill ${liveSplitDeleteVal ? 'checked' : ''}">
              <input type="checkbox" id="pLiveSplitDeleteFriend" ${liveSplitDeleteVal ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked)">
              <span class="plan-toggle-title">Delete friends</span>
            </label>
          </div>
        </div>
      </div>

      <div class="plan-modal-card plan-modal-card-pages">
        <div class="plan-section-head">
          <div>
            <div class="plan-modal-card-title" style="margin-bottom:2px">Pages Included</div>
          </div>
        </div>
        <div class="plan-pages-grid">${pageCheckboxes}</div>
      </div>
    </div>
    <div class="fa plan-modal-footer">
      <button class="btn btn-p plan-save-btn" onclick="adminSavePlan(${planId || 'null'})"><span class="plan-save-btn-icon" aria-hidden="true"></span>Save plan</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  window.__modalClassName = '';
  _updateLiveSplitNudgeHint();
  _updateVoiceLimitHint();
  _updatePlanWhatsAppHint();
}

// Live Split reminders through the WhatsApp Cloud API. Separate from nudges because Meta bills each message.
function planWhatsAppLimitLabel(p) {
  if (!p.live_split_wa_enabled || Number(p.live_split_wa_limit) === 0) return 'Disabled';
  const total = Number(p.live_split_wa_limit) === -1 ? 'Unlimited' : `${p.live_split_wa_limit}/${p.live_split_wa_limit_period || 'month'}`;
  const perFriend = Number(p.live_split_wa_same_friend_daily_limit) === -1 ? 'no friend cap' : `${p.live_split_wa_same_friend_daily_limit || 1}/friend/day`;
  return `${total} · ${perFriend}`;
}

function planWhatsAppCardHtml(plan) {
  const enabled = !!plan?.live_split_wa_enabled;
  const limit = plan?.live_split_wa_limit != null ? Number(plan.live_split_wa_limit) : 0;
  const period = ['day', 'week', 'month', 'year'].includes(String(plan?.live_split_wa_limit_period || '').toLowerCase())
    ? String(plan.live_split_wa_limit_period).toLowerCase() : 'month';
  const perFriend = plan?.live_split_wa_same_friend_daily_limit != null ? Number(plan.live_split_wa_same_friend_daily_limit) : 1;
  return `<div class="plan-modal-card plan-modal-card-compact">
          <div class="plan-modal-card-title">Live Split WhatsApp</div>
          <div class="plan-toggle-grid plan-toggle-grid-single" style="margin-bottom:10px">
            <label class="plan-toggle-tile plan-toggle-switch ${enabled ? 'checked' : ''}">
              <input type="checkbox" id="pLsWaEnabled" ${enabled ? 'checked' : ''} onchange="this.closest('.plan-toggle-tile')?.classList.toggle('checked', this.checked);_updatePlanWhatsAppHint()">
              <span class="plan-toggle-copy">
                <span class="plan-toggle-title">Enable WhatsApp reminders</span>
                <span class="plan-toggle-sub">Cloud API messages · Meta charges per message</span>
              </span>
            </label>
          </div>
          <div id="pLsWaFields" style="${enabled ? '' : 'opacity:.6'}">
            <label class="fl full">Usage limit
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLsWaLimit" value="${limit}" min="-1" step="1" style="flex:1" oninput="_updatePlanWhatsAppHint()">
                <select class="fi" id="pLsWaPeriod" style="max-width:140px" onchange="_updatePlanWhatsAppHint()">
                  ${['day', 'week', 'month', 'year'].map((value) => `<option value="${value}" ${period === value ? 'selected' : ''}>Per ${value}</option>`).join('')}
                </select>
                <span id="pLsWaHint" class="plan-ai-limit-badge"></span>
              </div>
              <div class="plan-field-help">-1 = Unlimited &middot; 0 = Disabled</div>
            </label>
            <label class="fl full">Same friend / day cap
              <div class="plan-ai-limit-row">
                <input class="fi" type="number" id="pLsWaSameFriend" value="${perFriend}" min="-1" step="1" style="flex:1" oninput="_updatePlanWhatsAppHint()">
                <span id="pLsWaSameFriendHint" class="plan-ai-limit-badge"></span>
              </div>
            </label>
          </div>
        </div>`;
}

function planWhatsAppFormValues() {
  const limit = parseInt(document.getElementById('pLsWaLimit')?.value ?? '0', 10);
  const perFriend = parseInt(document.getElementById('pLsWaSameFriend')?.value ?? '1', 10);
  return {
    live_split_wa_enabled: document.getElementById('pLsWaEnabled')?.checked ? 1 : 0,
    live_split_wa_limit: Number.isNaN(limit) ? 0 : Math.max(-1, limit),
    live_split_wa_limit_period: document.getElementById('pLsWaPeriod')?.value || 'month',
    live_split_wa_same_friend_daily_limit: Number.isNaN(perFriend) ? 1 : perFriend === -1 ? -1 : Math.max(1, perFriend),
  };
}

function _updatePlanWhatsAppHint() {
  const values = planWhatsAppFormValues();
  const wrap = document.getElementById('pLsWaFields');
  if (wrap) wrap.style.opacity = values.live_split_wa_enabled ? '1' : '.6';
  const hint = document.getElementById('pLsWaHint');
  const friendHint = document.getElementById('pLsWaSameFriendHint');
  if (hint) hint.textContent = !values.live_split_wa_enabled ? 'Disabled' : values.live_split_wa_limit === -1 ? 'Unlimited'
    : values.live_split_wa_limit === 0 ? 'No WhatsApp access' : `${values.live_split_wa_limit}/${values.live_split_wa_limit_period}`;
  if (friendHint) friendHint.textContent = !values.live_split_wa_enabled ? 'Disabled'
    : values.live_split_wa_same_friend_daily_limit === -1 ? 'Unlimited per friend/day' : `${values.live_split_wa_same_friend_daily_limit}/friend/day`;
}

function _updateAiLimitHint(val) {
  const n = parseInt(val, 10);
  const hint = document.getElementById('pAiLimitHint');
  if (!hint) return;
  hint.textContent = isNaN(n) ? '' : n === -1 ? 'Unlimited' : n === 0 ? 'No AI access' : `${n} queries/day`;
}

function _toggleVoicePlanFields() {
  const enabled = !!document.getElementById('pVoiceEnabled')?.checked;
  const wrap = document.getElementById('pVoiceFields');
  if (wrap) wrap.style.opacity = enabled ? '1' : '.6';
  _updateVoiceLimitHint();
}

function _toggleLiveSplitNudgeFields() {
  const enabled = !!document.getElementById('pLiveSplitNudgeEnabled')?.checked;
  const wrap = document.getElementById('pLiveSplitNudgeFields');
  if (wrap) wrap.style.opacity = enabled ? '1' : '.6';
  _updateLiveSplitNudgeHint();
}

function _updateLiveSplitNudgeHint() {
  const enabled = !!document.getElementById('pLiveSplitNudgeEnabled')?.checked;
  const rawLimit = parseInt(document.getElementById('pLiveSplitNudgeLimit')?.value ?? '0', 10);
  const period = document.getElementById('pLiveSplitNudgePeriod')?.value || 'day';
  const hint = document.getElementById('pLiveSplitNudgeHint');
  const sameFriendHint = document.getElementById('pLiveSplitSameFriendDailyHint');
  if (!hint) return;
  if (!enabled) {
    hint.textContent = 'Disabled';
    if (sameFriendHint) sameFriendHint.textContent = 'Disabled';
    return;
  }
  if (Number.isNaN(rawLimit)) {
    hint.textContent = '';
    return;
  }
  hint.textContent = rawLimit === -1 ? 'Unlimited' : rawLimit === 0 ? 'No nudge access' : `${rawLimit}/${period}`;
  if (sameFriendHint) {
    const rawSameFriend = parseInt(document.getElementById('pLiveSplitSameFriendDailyLimit')?.value ?? '1', 10);
    sameFriendHint.textContent = Number.isNaN(rawSameFriend) ? '' : rawSameFriend === -1 ? 'Unlimited per friend/day' : `${Math.max(1, rawSameFriend)}/friend/day`;
  }
}

function _updateVoiceLimitHint() {
  const enabled = !!document.getElementById('pVoiceEnabled')?.checked;
  const rawLimit = parseInt(document.getElementById('pVoiceLimit')?.value ?? '0', 10);
  const period = document.getElementById('pVoicePeriod')?.value || 'day';
  const hint = document.getElementById('pVoiceLimitHint');
  if (!hint) return;
  if (!enabled) {
    hint.textContent = 'Disabled';
    return;
  }
  if (Number.isNaN(rawLimit)) {
    hint.textContent = '';
    return;
  }
  hint.textContent = rawLimit === -1 ? 'Unlimited' : rawLimit === 0 ? 'No voice access' : `${rawLimit}/${period}`;
}

function setPlanAiMode(mode) {
  const input = document.getElementById('pAiMode');
  if (!input) return;
  input.value = String(mode || 'both');
  document.querySelectorAll('.plan-mode-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === input.value);
  });
}

async function adminSavePlan(planId) {
  const name = document.getElementById('pName').value.trim();
  if (!name) { toast('Plan name required', 'warning'); return; }
  const pages = [...document.querySelectorAll('.plan-page-cb:checked')].map(c => c.value);
  const aiLimit = parseInt(document.getElementById('pAiLimit')?.value ?? '-1', 10);
  const body = {
    name,
    description: document.getElementById('pDesc').value.trim(),
    price_monthly: parseFloat(document.getElementById('pMonthly').value)||0,
    price_yearly:  parseFloat(document.getElementById('pYearly').value)||0,
    is_free:   document.getElementById('pFree').checked ? 1 : 0,
    is_active: document.getElementById('pActive').checked ? 1 : 0,
    auto_assign_on_signup: document.getElementById('pSignupDefault').checked ? 1 : 0,
    allow_live_split_friend_delete: document.getElementById('pLiveSplitDeleteFriend')?.checked ? 1 : 0,
    live_split_nudge_enabled: document.getElementById('pLiveSplitNudgeEnabled')?.checked ? 1 : 0,
    live_split_nudge_limit: parseInt(document.getElementById('pLiveSplitNudgeLimit')?.value ?? '0', 10) || 0,
    live_split_nudge_limit_period: document.getElementById('pLiveSplitNudgePeriod')?.value || 'day',
    live_split_nudge_same_friend_daily_limit: parseInt(document.getElementById('pLiveSplitSameFriendDailyLimit')?.value ?? '1', 10) || 1,
    ai_query_limit: isNaN(aiLimit) ? -1 : aiLimit,
    ai_lookup_mode: document.getElementById('pAiMode')?.value || 'both',
    voice_ai_enabled: document.getElementById('pVoiceEnabled')?.checked ? 1 : 0,
    voice_ai_limit: parseInt(document.getElementById('pVoiceLimit')?.value ?? '0', 10) || 0,
    voice_ai_limit_period: document.getElementById('pVoicePeriod')?.value || 'day',
    ...planWhatsAppFormValues(),
    pages,
  };
  const r = planId
    ? await api(`/api/admin/plans/${planId}`, { method: 'PUT', body })
    : await api('/api/admin/plans', { method: 'POST', body });
  if (r?.success || r?.id) { closeModal(); toast('Plan saved', 'success'); await loadAdminPlans(); }
  else toast(r?.error || 'Failed', 'error');
}

async function adminDeletePlan(id) {
  if (!await confirmDialog('Delete this plan? Users with this subscription will lose access.')) return;
  const r = await api(`/api/admin/plans/${id}`, { method: 'DELETE' });
  if (r?.success) { toast('Plan deleted', 'success'); await loadAdminPlans(); }
  else toast(r?.error || 'Failed', 'error');
}

// â”€â”€ Subscriptions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
let _adminSubUsers = [];
let _adminSubPlans = [];
let _adminSubsData = [];
let _adminSubSearch = '';

async function loadAdminSubscriptions() {
  const [subData, usersData, plansData] = await Promise.all([
    api('/api/admin/subscriptions'),
    api('/api/admin/users'),
    api('/api/admin/plans'),
  ]);
  _adminSubsData = subData?.subscriptions || [];
  _adminSubUsers = (usersData?.users || []).map(u => ({ id: u.id, name: u.display_name, username: u.username }));
  _adminSubPlans = (plansData?.plans || []).map(p => ({ id: p.id, name: p.name }));
  _adminSubSearch = '';
  _renderAdminSubsPage();
}

function _buildSubSelects(selPlanId) {
  const userOpts = _adminSubUsers.map(u =>
    `<option value="${u.id}">${u.name} (@${u.username})</option>`
  ).join('');
  const planOpts = _adminSubPlans.map(p =>
    `<option value="${p.id}" ${p.id==selPlanId?'selected':''}>${p.name}</option>`
  ).join('');
  return { userOpts, planOpts };
}

async function adminSaveSub(id) {
  const plan_id = parseInt(document.getElementById('subPlan').value);
  const billing_cycle = document.getElementById('subCycle').value;
  const end_date = document.getElementById('subEnd')?.value || null;
  let r;
  if (id) {
    const status = document.getElementById('subStatus').value;
    r = await api(`/api/admin/subscriptions/${id}`, { method: 'PUT', body: { plan_id, billing_cycle, end_date, status } });
  } else {
    const user_id = parseInt(document.getElementById('subUser').value);
    const start_date = document.getElementById('subStart').value;
    r = await api('/api/admin/subscriptions', { method: 'POST', body: { user_id, plan_id, billing_cycle, start_date, end_date } });
  }
  if (r?.success || r?.id) { closeModal(); toast('Saved', 'success'); await loadAdminSubscriptions(); }
  else toast(r?.error || 'Failed', 'error');
}

async function adminDeleteSub(id) {
  if (!await confirmDialog('Delete this subscription? User will lose access to plan pages.')) return;
  const r = await api(`/api/admin/subscriptions/${id}`, { method: 'DELETE' });
  if (r?.success) { toast('Deleted', 'success'); await loadAdminSubscriptions(); }
  else toast(r?.error || 'Failed', 'error');
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// EMI TRACKER
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
let _emiFilter = 'active';
let _emiFilterTouched = false;
let _emiMenuId = null;
let _emiImportOpen = false;
let _emiCardMap = {};
let _emiTagFilter = '';
let _emiSearch = '';
let _emiRecords = [];
let _emiFiltered = [];
let _emiExpandedId = null;
let _emiMonth = currentMonthStr();
let _emiMonthlySummary = null;

let _friendEmiFilter = 'all';
let _friendEmiTagFilter = '';
let _friendEmiSearch = '';
let _friendEmiRecords = [];
let _friendEmiFiltered = [];
let _friendEmiExpandedId = null;

async function loadEmiTracker() {
  document.getElementById('main').innerHTML = '<div class="tab-content"><div style="text-align:center;padding:40px;color:var(--t3)">Loading...</div></div>';
  const [data, summary, cards] = await Promise.all([
    api('/api/emi/records'),
    api('/api/emi/summary?month=' + _emiMonth),
    Promise.resolve(api('/api/cc/cards')).catch(() => null)
  ]);
  if (!data) return;
  _emiRecords = Array.isArray(data) ? data : (data.records || []);
  _emiMonthlySummary = summary || null;
  _emiCardMap = {};
  (cards?.cards || []).forEach(c => { _emiCardMap[c.id] = c; });
  _emiMenuId = null; _emiImportOpen = false;
  emiTrackerDefaultFilter();
  renderEmiTracker();
}

// â”€â”€â”€ FRIEND EMI TRACKER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function loadFriendEmiTracker() {
  document.getElementById('main').innerHTML = '<div class="tab-content"><div style="text-align:center;padding:40px;color:var(--t3)">Loading...</div></div>';
  const [data, cards] = await Promise.all([
    api('/api/emi/records?for_friend=1'),
    Promise.resolve(api('/api/cc/cards')).catch(() => null)
  ]);
  if (!data) return;
  _friendEmiRecords = Array.isArray(data) ? data : (data.records || []);
  (cards?.cards || []).forEach(c => { _emiCardMap[c.id] = c; });
  friendEmiDefaultFilter();
  renderFriendEmiTracker();
}

// renderFriendEmiTracker, showAddFriendEmiModal and doSaveFriendEmi live in public/js/friend-emi-ui.js.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function emiChangeMonth(delta) {
  const [y, m] = _emiMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  _emiMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  document.getElementById('emiMonthLabel').textContent = _emiMonthLabel();
  // Reload just the monthly summary
  const summary = await api('/api/emi/summary?month=' + _emiMonth);
  _emiMonthlySummary = summary || null;
  renderEmiMonthlySummary();
}

async function emiGoToMonth(val) {
  if (!val) return;
  _emiMonth = val;
  const summary = await api('/api/emi/summary?month=' + _emiMonth);
  _emiMonthlySummary = summary || null;
  renderEmiMonthlySummary();
}

function _emiMonthLabel() {
  const [y, m] = _emiMonth.split('-').map(Number);
  return MONTHS[m - 1] + ' ' + y;
}

// renderEmiTracker, buildEmiMonthlySummaryHtml and renderEmiMonthlySummary live in emi-tracker-ui.js.

// â”€â”€â”€ EMI IMPORT â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function showEmiImportModal(forFriend = false, preferredMode = '') {
  openModal((forFriend ? 'Import Friend EMI' : 'Import EMI') + ' from Excel', `
    <input type="hidden" id="emiImportForFriend" value="${forFriend ? 1 : 0}">
    <div class="fg" style="margin-bottom:14px">
      <label class="fl full">File (.xlsx / .xls)
        <input type="file" accept=".xlsx,.xls" id="emiXlsxFile" class="fi">
      </label>
      <label class="fl">Password (if protected)
        <input type="password" id="emiXlsxPass" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      <label class="fl" style="justify-content:flex-end;padding-top:20px">
        <button class="btn btn-p" onclick="loadEmiSheets()">Load Sheets â†’</button>
      </label>
    </div>
    ${forFriend ? `
    <div style="margin-bottom:14px">
      <label class="fl full">Friend Name <span style="color:var(--red)">*</span>
        <input type="text" id="emiImportFriendName" class="fi" placeholder="e.g. Saurav">
      </label>
    </div>` : ''}
    <div style="background:var(--bg3);border-radius:10px;padding:12px 14px;margin-bottom:14px">
      <div style="font-size:12px;font-weight:700;color:var(--t2);margin-bottom:6px">IMPORT MODES</div>
      <div style="font-size:12px;color:var(--t3);line-height:1.5">
        <div><strong>Detailed Import</strong> â€” use this when your Excel already has principal, interest, total, or EMI columns.</div>
        <div style="margin-top:4px"><strong>Paid-Only Import</strong> â€” use this when your Excel only has date + amount paid each month. We calculate principal, interest, inferred rate, and total from the loan amount and the payment rows in Excel.</div>
      </div>
    </div>
    <div id="emiSheetArea"></div>
    <div id="emiMappingArea"></div>
    <div id="emiImportPreview"></div>
  `);
  window._emiImportPreferredMode = preferredMode || '';
}
async function loadEmiSheets() {
  const file = document.getElementById('emiXlsxFile').files[0];
  if (!file) { toast('Please select a file first', 'warning'); return; }
  const password = document.getElementById('emiXlsxPass').value;
  document.getElementById('emiSheetArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin-bottom:10px">Reading fileâ€¦</div>`;
  document.getElementById('emiMappingArea').innerHTML = '';
  document.getElementById('emiImportPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  if (password) fd.append('password', password);
  let res, data;
  try {
    res  = await fetch('/api/emi/import-excel/sheets', { method: 'POST', body: fd });
    data = await res.json();
  } catch (e) {
    document.getElementById('emiSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">Network error: ${e.message}</p>`;
    return;
  }
  if (data.error) {
    document.getElementById('emiSheetArea').innerHTML = `<p style="color:var(--red);font-size:13px">${escHtml(data.error)}</p>`;
    return;
  }
  const checkboxes = data.sheets.map((s, i) => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;cursor:pointer;background:var(--bg);margin-bottom:4px">
      <input type="checkbox" class="emi-sheet-cb" value="${escHtml(s)}" ${i===0?'checked':''} onchange="document.getElementById('emiMappingArea').innerHTML='';document.getElementById('emiImportPreview').innerHTML=''">
      <span style="font-size:13px">${escHtml(s)}</span>
    </label>`).join('');
  document.getElementById('emiSheetArea').innerHTML = `
    <div style="margin-bottom:12px">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:6px">SELECT SHEETS <span style="font-weight:400;color:var(--t3)">(check one or more)</span></div>
      ${checkboxes}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn btn-s" onclick="loadEmiColumnMapping()">Detailed Import â†’</button>
      <button class="btn btn-s" onclick="loadEmiSimpleMapping()" title="You only have dates &amp; amounts paid â€” provide loan amount and rate, we calculate the rest">Calculate from Loan Amount â†’</button>
    </div>`;
  if (window._emiImportPreferredMode === 'simple') loadEmiSimpleMapping();
}

function _getSelectedEmiSheets() {
  return [...document.querySelectorAll('.emi-sheet-cb:checked')].map(cb => cb.value);
}

async function loadEmiColumnMapping() {
  const file = document.getElementById('emiXlsxFile').files[0];
  const sheets = _getSelectedEmiSheets();
  if (!file) return;
  if (sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  const password = document.getElementById('emiXlsxPass')?.value || '';
  document.getElementById('emiMappingArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin:10px 0">Reading columnsâ€¦</div>`;
  document.getElementById('emiImportPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheet', sheets[0]);
  if (password) fd.append('password', password);
  const res  = await fetch('/api/emi/import-excel/headers', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('emiMappingArea').innerHTML = `<p style="color:var(--red);font-size:13px">${escHtml(data.error)}</p>`;
    return;
  }
  const cols = data.columns; // [{col, letter, header, sample}]
  const noneOpt = `<option value="0">â€” None / Skip â€”</option>`;
  const colOpts = (selected) => cols.map(c =>
    `<option value="${c.col}" ${c.col===selected?'selected':''}>${escHtml(c.letter)}: ${escHtml(c.header)}${c.sample?' ('+escHtml(c.sample)+')':''}</option>`
  ).join('');

  // default mapping â€” reset all to 0/unset
  const def = { srNo:0, date:0, principal:0, interest:0, gst:0, total:0, emiAmount:0, iPaid:0 };
  // auto-detect by header name (order matters: more specific checks first)
  cols.forEach(c => {
    const h = c.header.trim();
    if (/sr\.?\s*no/i.test(h))                                           def.srNo      = c.col;
    else if (/date/i.test(h))                                            def.date      = c.col;
    else if (/principal/i.test(h))                                       def.principal = c.col;
    else if (/interest/i.test(h) && !/gst/i.test(h))                    def.interest  = c.col;
    else if (/gst/i.test(h))                                             def.gst       = c.col;
    else if (/emi.*(amt|amount)/i.test(h) ||
             /total.*(with|w\/|incl|gst)/i.test(h) ||
             /\(\s*with\s*gst\s*\)/i.test(h))                            def.emiAmount = c.col;
    else if (/^total$/i.test(h) || /total.*(ex|excl|without|w\/o)/i.test(h)) def.total = c.col;
    else if (/i?\s*paid|amount\s*paid/i.test(h))                        def.iPaid     = c.col;
  });
  // fallback: if emiAmount not detected, try any "total" column
  if (!def.emiAmount && !def.total) {
    const tc = cols.find(c => /total/i.test(c.header));
    if (tc) def.emiAmount = tc.col;
  }

  const field = (id, label, required, selected, hint='') => `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
      <label style="font-size:12px;color:var(--t2);width:130px;flex-shrink:0">${label}${required?'<span style="color:var(--red)"> *</span>':''}</label>
      <select id="emiMap_${id}" class="fi" style="flex:1;font-size:12px;padding:5px 8px">
        ${required?'':noneOpt}
        ${colOpts(selected)}
      </select>
      ${hint?`<span style="font-size:11px;color:var(--t3);white-space:nowrap">${hint}</span>`:''}
    </div>`;

  document.getElementById('emiMappingArea').innerHTML = `
    <div style="background:var(--bg3);border-radius:10px;padding:14px;margin:12px 0">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:10px">MAP COLUMNS <span style="font-weight:400;color:var(--t3)">(from sheet: ${escHtml(sheets[0])})</span></div>
      ${field('srNo',      'Sr. No.',             false, def.srNo)}
      ${field('date',      'Date',                true,  def.date)}
      ${field('principal', 'Principal',           true,  def.principal)}
      ${field('interest',  'Interest',            false, def.interest,  'skip â†’ treated as 0')}
      ${field('gst',       'GST Amount',          false, def.gst,       'rate auto-read from header')}
      ${field('total',     'Total (ex-GST)',       false, def.total,     'principal + interest')}
      ${field('emiAmount', 'Total (with GST)',     false, def.emiAmount, 'used as EMI amount')}
      ${field('iPaid',     'Amount Paid',          false, def.iPaid)}
    </div>
    <div style="font-size:11px;color:var(--t3);margin:-6px 0 12px 0">* If "Total (with GST)" is not mapped, Total (ex-GST) + GST Amount will be used.</div>
    <button class="btn btn-s" onclick="previewEmiExcel()">Preview â†’</button>`;
}

function _getEmiMapping() {
  const ids = ['srNo','date','principal','interest','gst','total','emiAmount','iPaid'];
  const m = {};
  ids.forEach(id => {
    const el = document.getElementById('emiMap_' + id);
    if (el) m[id] = parseInt(el.value) || 0;
  });
  return m;
}

// â”€â”€â”€ SIMPLE IMPORT (loan amount + payment rows) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function loadEmiSimpleMapping() {
  const file   = document.getElementById('emiXlsxFile').files[0];
  const sheets = _getSelectedEmiSheets();
  if (!file) return;
  if (sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  const password = document.getElementById('emiXlsxPass')?.value || '';
  document.getElementById('emiMappingArea').innerHTML = `<div style="color:var(--t3);font-size:13px;margin:10px 0">Reading columnsâ€¦</div>`;
  document.getElementById('emiImportPreview').innerHTML = '';
  const fd = new FormData();
  fd.append('file', file); fd.append('sheet', sheets[0]);
  if (password) fd.append('password', password);
  const res  = await fetch('/api/emi/import-excel/headers', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) { document.getElementById('emiMappingArea').innerHTML = `<p style="color:var(--red);font-size:13px">${escHtml(data.error)}</p>`; return; }
  const cols = data.columns;
  const noneOpt = `<option value="0">â€” None / Skip â€”</option>`;
  const colOpts = (selected) => cols.map(c =>
    `<option value="${c.col}" ${c.col===selected?'selected':''}>${escHtml(c.letter)}: ${escHtml(c.header)}${c.sample?' ('+escHtml(c.sample)+')':''}</option>`
  ).join('');

  let defDate = 0, defSr = 0, defTotal = 0, defPaid = 0;
  cols.forEach(c => {
    const h = c.header.toLowerCase();
    if (/sr\.?\s*no/i.test(h))                   defSr   = c.col;
    else if (/date/i.test(h))                     defDate = c.col;
    else if (/total paid|amount paid|i paid/i.test(h)) defPaid = c.col;
    else if (/^total$|emi|installment|amount due/i.test(h)) defTotal = c.col;
  });

  const loanAmountInputs = sheets.length > 1
    ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
        ${sheets.map((sheet, idx) => `
          <label style="font-size:12px;color:var(--t2)">Loan Amount for ${escHtml(sheet)} <span style="color:var(--red)">*</span>
            <input type="number" id="simLoanAmt_${idx}" class="fi sim-loan-amt" data-sheet="${escHtml(sheet)}" placeholder="e.g. 50000" min="1" style="margin-top:4px" oninput="_simpleEmiCalcPreview()">
          </label>`).join('')}
      </div>`
    : `<div style="display:grid;grid-template-columns:1fr;gap:10px;margin-bottom:12px">
        <label style="font-size:12px;color:var(--t2)">Loan Amount (&#8377;) <span style="color:var(--red)">*</span>
          <input type="number" id="simLoanAmt" class="fi sim-loan-amt" data-sheet="__default__" placeholder="e.g. 50000" min="1" style="margin-top:4px" oninput="_simpleEmiCalcPreview()">
        </label>
      </div>`;

  document.getElementById('emiMappingArea').innerHTML = `
    <div style="background:var(--bg3);border-radius:10px;padding:14px;margin:12px 0">
      <div style="font-size:12px;font-weight:600;color:var(--t2);margin-bottom:12px">
        CALCULATE FROM LOAN AMOUNT
        <span style="font-weight:400;color:var(--t3);margin-left:6px">(from sheet: ${escHtml(sheets[0])})</span>
      </div>
      ${loanAmountInputs}
      <div id="simCalcHint" style="font-size:12px;color:var(--t3);margin-bottom:12px;min-height:18px"></div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <label style="font-size:12px;color:var(--t2);width:130px;flex-shrink:0">Sr. No.</label>
        <select id="simMap_sr" class="fi" style="flex:1;font-size:12px;padding:5px 8px">${noneOpt}${colOpts(defSr)}</select>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <label style="font-size:12px;color:var(--t2);width:130px;flex-shrink:0">Date <span style="color:var(--red)">*</span></label>
        <select id="simMap_date" class="fi" style="flex:1;font-size:12px;padding:5px 8px">${colOpts(defDate)}</select>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <label style="font-size:12px;color:var(--t2);width:130px;flex-shrink:0">Total <span style="color:var(--red)">*</span></label>
        <select id="simMap_total" class="fi" style="flex:1;font-size:12px;padding:5px 8px">${colOpts(defTotal || defPaid)}</select>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <label style="font-size:12px;color:var(--t2);width:130px;flex-shrink:0">Total Paid</label>
        <select id="simMap_paid" class="fi" style="flex:1;font-size:12px;padding:5px 8px">${noneOpt}${colOpts(defPaid)}</select>
      </div>
    </div>
    <button class="btn btn-s" onclick="previewEmiSimpleImport()">Preview â†’</button>`;
}

function _getSimpleLoanAmounts() {
  const amounts = {};
  document.querySelectorAll('.sim-loan-amt').forEach(input => {
    const key = input.getAttribute('data-sheet') || '__default__';
    const value = parseFloat(input.value);
    if (value > 0) amounts[key] = value;
  });
  return amounts;
}

function _simpleEmiCalcPreview() {
  const count = _getSelectedEmiSheets().length;
  const enteredCount = Object.keys(_getSimpleLoanAmounts()).length;
  const el = document.getElementById('simCalcHint');
  if (!el || enteredCount === 0) return;
  el.textContent = count > 1
    ? `Amounts entered: ${enteredCount}/${count}. We will infer the interest rate separately for each selected sheet using that sheet's payment rows.`
    : 'We will infer the interest rate from the Total column and use Total Paid only to decide which installments are already paid.';
}
async function previewEmiSimpleImport() {
  const file     = document.getElementById('emiXlsxFile').files[0];
  const sheets   = _getSelectedEmiSheets();
  const password = document.getElementById('emiXlsxPass')?.value || '';
  const forFriend = parseInt(document.getElementById('emiImportForFriend')?.value) || 0;
  const friendName = document.getElementById('emiImportFriendName')?.value?.trim() || '';
  const loanAmounts = _getSimpleLoanAmounts();
  const loanAmt  = loanAmounts.__default__ || Object.values(loanAmounts)[0];
  const dateCol  = document.getElementById('simMap_date')?.value || '2';
  const srCol    = document.getElementById('simMap_sr')?.value   || '0';
  const totalCol = document.getElementById('simMap_total')?.value || '0';
  const paidCol  = document.getElementById('simMap_paid')?.value || '0';
  if (!file || !loanAmt) { toast('Enter loan amount first', 'warning'); return; }
  if (!parseInt(totalCol)) { toast('Select the Total column', 'warning'); return; }
  if (sheets.length > 1 && sheets.some(sheet => !(parseFloat(loanAmounts[sheet]) > 0))) { toast('Enter loan amount for each selected sheet', 'warning'); return; }
  if (forFriend && !friendName) { toast('Enter friend name first', 'warning'); return; }
  if (sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  document.getElementById('emiImportPreview').innerHTML = `<div style="color:var(--t3);font-size:13px;margin:10px 0">Calculatingâ€¦</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  fd.append('loan_amount', loanAmt);
  fd.append('loan_amounts', JSON.stringify(loanAmounts));
  fd.append('date_col', dateCol);
  fd.append('sr_col', srCol);
  fd.append('total_col', totalCol);
  fd.append('paid_col', paidCol);
  if (password) fd.append('password', password);
  const res  = await fetch('/api/emi/import-excel/simple-preview', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) { document.getElementById('emiImportPreview').innerHTML = `<p style="color:var(--red);font-size:13px">${escHtml(data.error)}</p>`; return; }
  const { results, errors } = data;
  let html = '';
  results.forEach(({ sheet, emiData, installments }) => {
    const paidCount = installments.filter(i => i.paid_amount >= i.emi_amount * 0.999).length;
    const allPaid   = paidCount === installments.length;
    const totalAmt  = installments.reduce((s, i) => s + i.emi_amount, 0);
    const totalInt  = installments.reduce((s, i) => s + i.interest_component, 0);
    const totalPr   = installments.reduce((s, i) => s + i.principal_component, 0);
    html += `
      <div style="background:var(--bg3);border-radius:10px;padding:14px;margin:8px 0;font-size:13px">
        ${sheets.length > 1 ? `<div style="font-size:11px;color:var(--t3);margin-bottom:4px">Sheet: ${escHtml(sheet)}</div>` : ''}
        <div style="font-weight:700;font-size:15px;margin-bottom:10px">${escHtml(emiData.name)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 20px;color:var(--t2)">
          <div>Principal: <strong>${fmtCur(Math.round(totalPr*100)/100)}</strong></div>
          <div>Installments: <strong>${installments.length}</strong></div>
          <div>Status: <strong style="color:${allPaid?'var(--primary)':'var(--green)'}">${allPaid?'Completed':'Active'}</strong></div>
          <div>Paid: <strong style="color:var(--amber)">${paidCount} / ${installments.length}</strong></div>
          <div>Rate: <strong>${emiData.annual_rate}% p.a.</strong></div>
          <div>Monthly EMI: <strong>${fmtCur(installments[0]?.emi_amount||0)}</strong></div>
          <div>Total Interest: <strong>${fmtCur(Math.round(totalInt*100)/100)}</strong></div>
          <div>Start: <strong>${installments[0]?.due_date||'-'}</strong></div>
          <div>End: <strong>${installments[installments.length-1]?.due_date||'-'}</strong></div>
          <div style="grid-column:span 2">Grand Total: <strong>${fmtCur(Math.round(totalAmt*100)/100)}</strong></div>
        </div>
      </div>`;
  });
  errors.forEach(({ sheet, error }) => {
    html += `<div style="background:rgba(239,68,68,0.07);border:1px solid rgba(239,68,68,0.25);border-radius:8px;padding:10px 14px;margin:6px 0;font-size:13px;color:var(--red)"><b>${escHtml(sheet)}:</b> ${escHtml(error)}</div>`;
  });
  if (results.length > 0) {
    html += `<div class="fa" style="margin-top:10px">
      <button class="btn btn-p" onclick="doEmiSimpleImport()">Import ${results.length > 1 ? results.length + ' EMIs' : 'EMI'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`;
  }
  document.getElementById('emiImportPreview').innerHTML = html;
}

async function doEmiSimpleImport() {
  const file     = document.getElementById('emiXlsxFile').files[0];
  const sheets   = _getSelectedEmiSheets();
  const password = document.getElementById('emiXlsxPass')?.value || '';
  const forFriend = parseInt(document.getElementById('emiImportForFriend')?.value) || 0;
  const friendName = document.getElementById('emiImportFriendName')?.value?.trim() || '';
  const loanAmounts = _getSimpleLoanAmounts();
  const loanAmt  = loanAmounts.__default__ || Object.values(loanAmounts)[0];
  const dateCol  = document.getElementById('simMap_date')?.value || '2';
  const srCol    = document.getElementById('simMap_sr')?.value   || '0';
  const totalCol = document.getElementById('simMap_total')?.value || '0';
  const paidCol  = document.getElementById('simMap_paid')?.value || '0';
  if (!file) return;
  if (!loanAmt) { toast('Enter loan amount first', 'warning'); return; }
  if (!parseInt(totalCol)) { toast('Select the Total column', 'warning'); return; }
  if (sheets.length > 1 && sheets.some(sheet => !(parseFloat(loanAmounts[sheet]) > 0))) { toast('Enter loan amount for each selected sheet', 'warning'); return; }
  if (forFriend && !friendName) { toast('Enter friend name first', 'warning'); return; }
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  fd.append('loan_amount', loanAmt);
  fd.append('loan_amounts', JSON.stringify(loanAmounts));
  fd.append('date_col', dateCol);
  fd.append('sr_col', srCol);
  fd.append('total_col', totalCol);
  fd.append('paid_col', paidCol);
  if (password)  fd.append('password', password);
  if (forFriend) fd.append('for_friend', '1');
  if (friendName) fd.append('friend_name', friendName);
  const res  = await fetch('/api/emi/import-excel/simple', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) {
    const count = data.imported || 1;
    toast(`${count} EMI${count>1?'s':''} imported successfully`, 'success');
    closeModal();
    if (forFriend) await loadFriendEmiTracker(); else await loadEmiTracker();
  } else {
    toast('Import failed: ' + (data.error || 'Unknown error'), 'error');
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

async function previewEmiExcel() {
  const file     = document.getElementById('emiXlsxFile').files[0];
  const sheets   = _getSelectedEmiSheets();
  const password = document.getElementById('emiXlsxPass')?.value || '';
  if (!file) return;
  if (sheets.length === 0) { toast('Select at least one sheet', 'warning'); return; }
  document.getElementById('emiImportPreview').innerHTML = `<div style="color:var(--t3);font-size:13px;margin:10px 0">Loading previewâ€¦</div>`;
  const mapping = _getEmiMapping();
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password) fd.append('password', password);
  if (Object.keys(mapping).length) fd.append('mapping', JSON.stringify(mapping));
  const res  = await fetch('/api/emi/import-excel/preview', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.error) {
    document.getElementById('emiImportPreview').innerHTML = `<p style="color:var(--red);font-size:13px">${escHtml(data.error)}</p>`;
    return;
  }
  const { results, errors } = data;
  let html = '';
  results.forEach(({ sheet, emiData, installments }) => {
    const paidCount  = installments.filter(i => i.paid_amount >= i.emi_amount * 0.999).length;
    const allPaid    = paidCount === installments.length;
    const totalAmt   = installments.reduce((s, i) => s + i.emi_amount, 0);
    const totalGst   = installments.reduce((s, i) => s + (i.gst_amount || 0), 0);
    const totalExGst = totalAmt - totalGst;
    const hasGst     = totalGst > 0;
    html += `
      <div style="background:var(--bg3);border-radius:10px;padding:14px;margin:8px 0;font-size:13px">
        ${sheets.length > 1 ? `<div style="font-size:11px;color:var(--t3);margin-bottom:4px">Sheet: ${escHtml(sheet)}</div>` : ''}
        <div style="font-weight:700;font-size:15px;margin-bottom:10px">${escHtml(emiData.name)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 20px;color:var(--t2)">
          <div>Installments: <strong>${installments.length}</strong></div>
          <div>Status: <strong style="color:${allPaid?'var(--primary)':'var(--green)'}">${allPaid?'Completed':'Active'}</strong></div>
          <div>Paid: <strong style="color:var(--amber)">${paidCount} / ${installments.length}</strong></div>
          <div>Rate: <strong>${emiData.annual_rate}% p.a.</strong></div>
          <div>Start: <strong>${installments[0]?.due_date||'-'}</strong></div>
          <div>End: <strong>${installments[installments.length-1]?.due_date||'-'}</strong></div>
          ${hasGst ? `
          <div>Total (ex-GST): <strong>${fmtCur(Math.round(totalExGst*100)/100)}</strong></div>
          <div>GST (${emiData.gst_rate}%): <strong>${fmtCur(Math.round(totalGst*100)/100)}</strong></div>
          <div style="grid-column:span 2">Grand Total (with GST): <strong>${fmtCur(Math.round(totalAmt*100)/100)}</strong></div>
          ` : `
          <div style="grid-column:span 2">Grand Total: <strong>${fmtCur(Math.round(totalAmt*100)/100)}</strong></div>
          `}
        </div>
      </div>`;
  });
  errors.forEach(({ sheet, error }) => {
    html += `<div style="background:rgba(239,68,68,0.07);border:1px solid rgba(239,68,68,0.25);border-radius:8px;padding:10px 14px;margin:6px 0;font-size:13px;color:var(--red)">
      <b>${escHtml(sheet)}:</b> ${escHtml(error)}</div>`;
  });
  if (results.length > 0) {
    html += `<div class="fa" style="margin-top:10px">
      <button class="btn btn-p" onclick="doEmiImport()">Import ${results.length > 1 ? results.length + ' EMIs' : 'EMI'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`;
  }
  document.getElementById('emiImportPreview').innerHTML = html;
}

async function doEmiImport() {
  const file      = document.getElementById('emiXlsxFile').files[0];
  const sheets    = _getSelectedEmiSheets();
  const password  = document.getElementById('emiXlsxPass')?.value || '';
  const forFriend = parseInt(document.getElementById('emiImportForFriend')?.value) || 0;
  const friendName = document.getElementById('emiImportFriendName')?.value?.trim() || '';
  if (!file) return;
  if (forFriend && !friendName) { toast('Enter friend name first', 'warning'); return; }
  const mapping = _getEmiMapping();
  const fd = new FormData();
  fd.append('file', file);
  fd.append('sheets', JSON.stringify(sheets));
  if (password)   fd.append('password', password);
  if (forFriend)  fd.append('for_friend', '1');
  if (friendName) fd.append('friend_name', friendName);
  if (Object.keys(mapping).length) fd.append('mapping', JSON.stringify(mapping));
  const res  = await fetch('/api/emi/import-excel', { method: 'POST', body: fd });
  const data = await res.json();
  if (data.success) {
    const count = data.imported || 1;
    toast(`${count} EMI${count>1?'s':''} imported successfully`, 'success');
    closeModal();
    if (forFriend) await loadFriendEmiTracker(); else await loadEmiTracker();
  } else {
    toast('Import failed: ' + (data.error || 'Unknown error'), 'error');
  }
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function renderEmiCard(r) {
  const isExpanded = String(_emiExpandedId) === String(r.id);
  const icons = {
    edit:'<path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m14 5 5 5"/>',
    split:'<circle cx="8" cy="7" r="3"/><path d="M2 21v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6m1 4a5 5 0 0 1 4 5v2"/>',
    expense:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
    card:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 15h3"/>',
    pdf:'<path d="M14 2H5v20h14V7Z"/><path d="M14 2v6h5M12 11v7m-3-3 3 3 3-3"/>',
    trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
    details:isExpanded?'<path d="m6 15 6-6 6 6"/>':'<path d="m6 9 6 6 6-6"/>'
  };
  const action=(icon,label,handler,state='')=>`<button type="button" class="emi-icon-action ${state}" title="${label}" aria-label="${label}" onclick="event.stopPropagation();${handler}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[icon]}</svg></button>`;
  const statusMeta = {
    active:    { color: 'var(--green)',   label: 'Active',      barColor: 'var(--green)',   bg: 'rgba(34,197,94,0.06)',   border: 'rgba(34,197,94,0.25)' },
    pending:   { color: '#6c8ebf',        label: 'Not Started', barColor: '#6c8ebf',        bg: 'rgba(108,142,191,0.07)', border: 'rgba(108,142,191,0.3)' },
    saved:     { color: 'var(--amber)',   label: 'Saved',       barColor: 'var(--amber)',   bg: 'rgba(245,158,11,0.06)',  border: 'rgba(245,158,11,0.25)' },
    completed: { color: 'var(--primary)', label: 'Completed',   barColor: 'var(--primary)', bg: 'rgba(22,163,74,0.05)',   border: 'rgba(22,163,74,0.2)' },
  };
  const sm = statusMeta[r.status] || { color: 'var(--t3)', label: r.status, barColor: 'var(--t3)', bg: '', border: '' };
  const progress = (r.status === 'active' || r.status === 'completed' || r.status === 'pending')
    ? Math.round((r.paidCount || 0) / r.tenure_months * 100) : null;
  let installmentsHtml = '';
  if (isExpanded) {
    if (r.status === 'active' || r.status === 'completed' || r.status === 'pending') installmentsHtml = renderEmiInstallments(r);
    else installmentsHtml = '<div style="text-align:center;padding:20px;color:var(--t3);font-size:13px">Activate this EMI to generate the installment schedule and start tracking payments.</div>';
  }

  return `<div class="emi-card" id="emiCard${r.id}" style="background:${sm.bg};border-color:${sm.border}">
    <div class="emi-card-header" onclick="_emiExpandedId=(String(_emiExpandedId)===String(${r.id})?null:${r.id});reRenderEmiCard(${r.id})" style="display:block">
      <div class="emi-card-top">
        <div class="emi-card-main">
          <div class="emi-card-title-row">
            <span class="emi-card-title">${escHtml(r.name)}</span>
            <span class="emi-card-badge" style="color:${sm.color};background:${sm.color}22">${sm.label}</span>
            ${r.friend_name ? '<span class="emi-card-badge emi-card-badge-blue">Friend: ' + escHtml(r.friend_name) + '</span>' : ''}
            ${r.tag ? '<span class="emi-card-badge emi-card-badge-muted">' + escHtml(r.tag) + '</span>' : ''}
          </div>
          ${r.description ? '<div class="emi-card-desc">' + escHtml(r.description) + '</div>' : ''}
        </div>
        <div class="emi-card-actions">
          ${r.status === 'saved' ? '<button class="btn btn-p btn-sm" onclick="event.stopPropagation();showActivateModal(' + r.id + ')">Activate</button>' : ''}
          ${action('edit','Edit EMI info','showEditEmiInfoModal('+r.id+')')}
          ${!r.for_friend ? action('split','Split with friends','openEmiFriendSplit('+r.id+')') : ''}
          ${!r.for_friend&&['active','pending'].includes(r.status) ? action('expense',r.expenses_added?'In Expenses - add again':'Add installments to Expenses','showAddEmiExpensesModal('+r.id+','+(r.expenses_added?1:0)+')',r.expenses_added?'is-added':'') : ''}
          ${['active','pending','completed'].includes(r.status) ? action('card',r.credit_card_id?'In Credit Card - change card':'Add to credit card EMI billing','showAddEmiToCreditCardModal('+r.id+','+(r.credit_card_id||0)+','+(r.gst_rate||0)+')',r.credit_card_id?'is-linked':'') : ''}
          ${r.status === 'active' ? (() => { const next = (r.installments||[]).find(i => i.paid_amount === 0); return next ? '<button class="btn btn-p btn-sm emi-pay-action" onclick="event.stopPropagation();showPayInstallmentModal(' + next.id + ',' + next.emi_amount + ',' + r.id + ')">Pay #' + next.installment_no + '</button>' : ''; })() : ''}
          ${action('pdf','Download EMI PDF','downloadEmiDetailPdf('+r.id+')')}
          ${action('trash','Delete EMI','deleteEmiRecord('+r.id+')','is-danger')}
          ${action('details',isExpanded?'Collapse details':'Expand details','_emiExpandedId=(String(_emiExpandedId)===String('+r.id+')?null:'+r.id+');reRenderEmiCard('+r.id+')')}
        </div>
      </div>
      <div class="emi-card-meta">
        <span>Principal: <strong>${fmtCur(r.principal)}</strong></span>
        <span>Rate: <strong>${r.annual_rate}% p.a.</strong></span>
        <span>Tenure: <strong>${r.tenure_months} months</strong></span>
        <span>EMI: <strong class="emi-card-meta-highlight">${fmtCur(r.monthly_emi)}/mo</strong></span>
        ${(r.status === 'active' || r.status === 'pending') ? '<span>Paid: <strong>' + (r.paidCount || 0) + '/' + r.tenure_months + '</strong></span>' : ''}
      </div>
      ${progress !== null ? '<div class="emi-card-progress"><div class="emi-card-progress-track"><div class="emi-card-progress-fill" style="width:' + progress + '%;background:' + sm.barColor + ';"></div></div></div>' : ''}
    </div>
    ${isExpanded ? '<div class="emi-card-body">' + installmentsHtml + '</div>' : ''}
  </div>`;
}
async function showAddEmiToCreditCardModal(emiId, currentCardId = 0, gstRate = 0) {
  const data = await api('/api/cc/cards');
  const cards = data?.cards || [];
  if (!cards.length) {
    toast('Add a credit card first', 'warning');
    return;
  }
  const options = cards.map(c =>
    `<option value="${c.id}" ${(parseInt(currentCardId) === c.id) ? 'selected' : ''}>${escHtml(c.card_name)}${c.bank_name ? ' - ' + escHtml(c.bank_name) : ''}${c.last4 ? ' (' + escHtml(c.last4) + ')' : ''}</option>`
  ).join('');
  openModal('Add To Credit Card EMIs', `
    <div style="color:var(--t2);font-size:13px;line-height:1.5;margin-bottom:14px">
      We will add this EMI into the matching monthly billing cycles for the selected credit card. Missing cycles will be created automatically, and existing EMI entries for this loan will be refreshed instead of duplicated.
    </div>
    <label class="fl full">Credit Card
      <select id="emiCcLinkCard" class="fi">${options}</select>
    </label>
    ${gstRate > 0 ? `
    <label class="fl full" style="margin-top:12px">GST Billing Month
      <select id="emiCcLinkGstOffset" class="fi">
        <option value="0">Same billing month</option>
        <option value="1">Next billing month</option>
      </select>
    </label>` : ''}
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="doAddEmiToCreditCard(${emiId})">Save</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>
  `);
}

async function doAddEmiToCreditCard(emiId) {
  const credit_card_id = parseInt(document.getElementById('emiCcLinkCard')?.value) || 0;
  const gst_month_offset = parseInt(document.getElementById('emiCcLinkGstOffset')?.value) || 0;
  if (!credit_card_id) { toast('Select a credit card', 'warning'); return; }
  const res = await api('/api/emi/records/' + emiId + '/add-credit-card', {
    method: 'POST',
    body: { credit_card_id, gst_month_offset }
  });
  if (res?.success) {
    closeModal();
    toast('EMI added to credit card billing', 'success');
    if (currentTab === 'friendemis') await loadFriendEmiTracker();
    else await loadEmiTracker();
  } else {
    toast(res?.error || 'Failed to add EMI to credit card billing', 'error');
  }
}
function renderEmiInstallments(r) {
  if (!r.installments || r.installments.length === 0) {
    return '<div style="text-align:center;padding:24px;color:var(--t3);font-size:13px">No installments found</div>';
  }
  const shortDate = (val) => {
    if (!val) return '-';
    return String(val).slice(0, 10);
  };
  const today = todayStr();
  const rows = r.installments.map(inst => {
    const dueDate = shortDate(inst.due_date);
    const isPaid = inst.paid_amount > 0;
    const isOverdue = !isPaid && dueDate < today;
    let rowStyle = '';
    if (isPaid) rowStyle = 'background:rgba(34,197,94,0.07)';
    else if (isOverdue) rowStyle = 'background:rgba(239,68,68,0.07)';

    const isManual = inst.principal_component < 0 || inst.interest_component < 0;
    const gstCell = r.gst_rate > 0 ? '<td class="td-m" style="color:var(--t3)">' + (isManual ? 'â€”' : (inst.gst_amount || 0).toFixed(2)) + '</td>' : '';
    const emiCell = isPaid
      ? '<span style="font-weight:700">' + inst.emi_amount.toFixed(2) + '</span>'
      : '<span style="font-weight:700">' + inst.emi_amount.toFixed(2) + '</span> <button class="inst-edit-btn" title="Edit amount" onclick="showEditInstallmentModal(' + inst.id + ',' + inst.emi_amount + ',' + r.id + ')">Edit</button>';
    const statusCell = isPaid
      ? '<span style="color:var(--green);font-size:12px;font-weight:600">&#10003; ' + fmtCur(inst.paid_amount) + '<br><span style="font-size:10px;color:var(--t3)">' + (inst.paid_date || '') + '</span></span>'
      : '<button class="btn btn-p btn-sm" onclick="showPayInstallmentModal(' + inst.id + ',' + inst.emi_amount + ',' + r.id + ')">Pay</button>';

    const princCell = isManual ? '<td class="td-m" style="color:var(--t3)">â€”</td>' : '<td class="td-m">' + inst.principal_component.toFixed(2) + '</td>';
    const intCell   = isManual ? '<td class="td-m" style="color:var(--t3)">â€”</td>' : '<td class="td-m">' + inst.interest_component.toFixed(2) + '</td>';

    return '<tr style="' + rowStyle + '">' +
      '<td style="text-align:center;white-space:nowrap">' + statusCell + '</td>' +
      '<td style="text-align:center;font-weight:600;font-family:var(--mono)">' + inst.installment_no + '</td>' +
      '<td style="text-align:center;font-size:12px">' + dueDate + '</td>' +
      princCell + intCell +
      gstCell +
      '<td class="td-m">' + emiCell + '</td>' +
      '</tr>';
  }).join('');

  const totalPaid = r.installments.reduce((s, i) => s + (i.paid_amount || 0), 0);
  const remaining = r.grand_total - totalPaid;
  const gstHeader = r.gst_rate > 0 ? '<th style="text-align:right">GST</th>' : '';

  const unpaidCount = r.installments.filter(i => i.paid_amount === 0).length;

  return `
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:12px;background:var(--bg);border-radius:8px">
      <span style="font-size:12px;color:var(--t2)">Total: <strong>${fmtCur(r.grand_total)}</strong></span>
      <span style="font-size:12px;color:var(--green)">Paid: <strong>${fmtCur(totalPaid)}</strong></span>
      <span style="font-size:12px;color:var(--amber)">Remaining: <strong>${fmtCur(remaining)}</strong></span>
      <span style="font-size:12px;color:var(--t2)">Start: <strong>${shortDate(r.start_date)}</strong></span>
      <div style="margin-left:auto;display:flex;gap:6px">
        ${unpaidCount > 0 ? `<button class="btn btn-s btn-sm" onclick="showBulkEditModal(${r.id},${r.monthly_emi},${unpaidCount})">Bulk Edit (${unpaidCount} unpaid)</button>` : ''}
        <button class="btn btn-s btn-sm" onclick="showEditEmiInfoModal(${r.id})">Edit Info</button>
      </div>
    </div>
    <div style="overflow-x:auto"><table style="min-width:900px">
      <thead><tr>
        <th>Pay</th><th>#</th><th>Due Date</th><th style="text-align:right">Principal</th><th style="text-align:right">Interest</th>
        ${gstHeader}
        <th style="text-align:right">EMI</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

async function reRenderEmiCard(id) {
  const isFriend = currentTab === 'friendemis';
  if (isFriend) { await friendEmiRefresh(); return; }
  if (currentTab === 'emitracker') { await emiTrackerRefresh(); return; }
  const store    = isFriend ? _friendEmiRecords : _emiRecords;
  const expId    = isFriend ? _friendEmiExpandedId : _emiExpandedId;
  const sameId = (a, b) => String(a) === String(b);
  if (sameId(expId, id)) {
    const data = await api('/api/emi/records/' + id);
    if (!data) return;
    const r = data.record || data;
    const idx = store.findIndex(x => sameId(x.id, id));
    if (idx >= 0) store[idx] = r;
  }
  const r = store.find(x => sameId(x.id, id));
  if (!r) return;
  const el = document.getElementById('emiCard' + r.id) || document.getElementById('emiCard' + id);
  if (el) el.outerHTML = renderEmiCard(r);
}

async function showActivateModal(id) {
  const today = todayStr();
  const isFriend = currentTab === 'friendemis';
  if (!isFriend && !_expenseCategories.length) await loadExpenseCategories();
  const expensesSection = isFriend ? '' :
    '<label class="fl" style="flex-direction:row;align-items:center;gap:8px;margin-top:12px">' +
    '<input type="checkbox" id="emiAddExpenses" checked style="width:auto;margin:0" onchange="_emiExpTypeToggle()"> Add installments to Expenses</label>' +
    '<div id="emiExpTypeWrap" style="margin-top:10px">' +
    '<label class="fl">Expense Type<select class="fi" id="emiExpType">' +
    '<option value="0">Fair (Essential)</option><option value="1">Extra (Discretionary)</option>' +
    '</select></label>' +
    '<label class="fl">Expense Category' + expenseCategoryDatalistHtml('') + '</label></div>';
  showModal('<div class="modal-title">Activate EMI</div>' +
    '<p style="color:var(--t2);font-size:14px;margin-bottom:16px">Choose start date to generate the installment schedule.</p>' +
    '<label class="fl">Start Date<input class="fi" type="date" id="emiStartDate" value="' + today + '"></label>' +
    expensesSection +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doActivateEmiTracker(' + id + ')">Activate</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>');
}

async function doActivateEmiTracker(id) {
  const start_date = document.getElementById('emiStartDate').value;
  if (!start_date) { toast('Pick a start date', 'warning'); return; }
  const isFriend = currentTab === 'friendemis';
  const add_expenses = !isFriend && document.getElementById('emiAddExpenses')?.checked;
  const expense_type = add_expenses ? parseInt(document.getElementById('emiExpType').value) : 0;
  const expense_category = add_expenses ? (document.getElementById('eCategory')?.value.trim() || null) : null;
  const r = await api('/api/emi/records/' + id + '/activate', { method: 'POST', body: { start_date, add_expenses, expense_type, expense_category } });
  if (r?.success) {
    closeModal();
    toast('Activated! Installments created.', 'success');
    if (isFriend) await loadFriendEmiTracker(); else await loadEmiTracker();
  } else toast(r?.error || 'Failed', 'error');
}

function showPayInstallmentModal(instId, emiAmt, emiId) {
  const today = todayStr();
  showModal('<div class="modal-title">Mark Installment Paid</div>' +
    '<div class="fg">' +
    '<label class="fl">Amount Paid (&#8377;)<input class="fi" type="number" id="payAmt" value="' + emiAmt + '" step="0.01"></label>' +
    '<label class="fl">Payment Date<input class="fi" type="date" id="payDate" value="' + today + '"></label>' +
    '</div>' +
    '<label class="fl" style="margin-top:8px">Notes (optional)<input class="fi" type="text" id="payNotes" placeholder="e.g. Paid via NEFT"></label>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doPayInstallment(' + instId + ',' + emiId + ')">Mark Paid</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>');
}

async function doPayInstallment(instId, emiId) {
  const paid_amount = parseFloat(document.getElementById('payAmt').value);
  const paid_date = document.getElementById('payDate').value;
  const notes = document.getElementById('payNotes').value.trim();
  if (!paid_amount || !paid_date) { toast('Fill all fields', 'warning'); return; }
  const r = await api('/api/emi/installments/' + instId + '/pay', { method: 'PUT', body: { paid_amount, paid_date, notes } });
  if (r?.success) {
    closeModal();
    toast(currentTab === 'friendemis' ? 'Marked as received' : 'Installment marked paid!', 'success');
    if (currentTab === 'friendemis') await friendEmiRefresh();
    else if (currentTab === 'emitracker') await emiTrackerRefresh();
    else { _emiExpandedId = emiId; await reRenderEmiCard(emiId); }
  } else toast(r?.error || 'Failed', 'error');
}

async function deleteEmiRecord(id) {
  if (!await confirmDialog('Delete this EMI record? All installments will also be deleted.')) return;
  const r = await api('/api/emi/records/' + id, { method: 'DELETE' });
  if (r?.success) {
    toast('Deleted', 'success');
    if (currentTab === 'friendemis') {
      _friendEmiRecords = _friendEmiRecords.filter(x => x.id !== id);
      if (_friendEmiExpandedId === id) _friendEmiExpandedId = null;
      renderFriendEmiTracker();
    } else {
      _emiRecords = _emiRecords.filter(x => x.id !== id);
      if (_emiExpandedId === id) _emiExpandedId = null;
      await emiTrackerRefresh();
    }
  } else toast(r?.error || 'Failed', 'error');
}

function _emiExpTypeToggle() {
  const wrap = document.getElementById('emiExpTypeWrap');
  if (wrap) wrap.style.display = document.getElementById('emiAddExpenses').checked ? '' : 'none';
}

async function showAddEmiExpensesModal(id, alreadyAdded) {
  if (!_expenseCategories.length) await loadExpenseCategories();
  const warning = alreadyAdded
    ? '<p style="color:var(--amber);font-size:13px;margin-bottom:12px">âš  Expenses are already added. Adding again will replace all existing entries.</p>'
    : '';
  showModal('<div class="modal-title">Add to Expenses</div>' +
    warning +
    '<label class="fl">Expense Type<select class="fi" id="emiExpType">' +
    '<option value="0">Fair (Essential)</option><option value="1">Extra (Discretionary)</option>' +
    '</select></label>' +
    '<label class="fl">Expense Category' + expenseCategoryDatalistHtml('') + '</label>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doAddEmiExpenses(' + id + ')">Add to Expenses</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>');
}

async function doAddEmiExpenses(id) {
  const expense_type = parseInt(document.getElementById('emiExpType').value);
  const expense_category = document.getElementById('eCategory')?.value.trim() || null;
  const r = await api('/api/emi/records/' + id + '/add-expenses', { method: 'POST', body: { expense_type, expense_category } });
  if (r?.success) {
    closeModal();
    const rec = _emiRecords.find(x => String(x.id) === String(id));
    if (rec) rec.expenses_added = 1;
    reRenderEmiCard(id);
    toast('Expenses added successfully', 'success');
  } else toast(r?.error || 'Failed', 'error');
}

// â”€â”€ Individual installment amount edit â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function showEditInstallmentModal(instId, currentAmt, emiId) {
  const rec = [...(_emiRecords || []), ...(_friendEmiRecords || [])].find(x => String(x.id) === String(emiId));
  const inst = rec?.installments?.find(i => String(i.id) === String(instId));
  const interest = inst?.interest_component || 0;
  const currentPrinc = inst?.principal_component || 0;
  showModal(
    '<div class="modal-title">Edit Installment #' + (inst?.installment_no || '') + '</div>' +
    '<label class="fl" style="flex-direction:row;align-items:center;gap:8px;margin-bottom:14px">' +
    '<input type="checkbox" id="instAutoEmi" checked style="width:auto;margin:0" onchange="instToggleMode()"> Auto-calculate EMI from Interest + Principal</label>' +
    '<div class="fg">' +
    '<label class="fl">Interest (&#8377;)<input class="fi" type="number" id="editInstInterest" value="' + interest.toFixed(2) + '" step="0.01" oninput="instLive()"></label>' +
    '<label class="fl">Principal (&#8377;)<input class="fi" type="number" id="editInstPrinc" value="' + currentPrinc.toFixed(2) + '" step="0.01" oninput="instLive()"></label>' +
    '</div>' +
    '<label class="fl" style="margin-top:8px">EMI Amount (&#8377;)<input class="fi" type="number" id="editInstAmt" value="' + currentAmt.toFixed(2) + '" step="0.01" min="1" oninput="instEmiLive()" readonly style="background:var(--bg);color:var(--t3)"></label>' +
    '<div id="editInstPreview" style="background:var(--bg);border-radius:8px;padding:10px 14px;font-size:13px;color:var(--t2);margin-top:4px"></div>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doEditInstallment(' + instId + ',' + emiId + ')">Save</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>'
  );
}

function instToggleMode() {
  const auto = document.getElementById('instAutoEmi').checked;
  const emiEl = document.getElementById('editInstAmt');
  const intEl = document.getElementById('editInstInterest');
  const prEl = document.getElementById('editInstPrinc');
  if (auto) {
    emiEl.readOnly = true; emiEl.style.background = 'var(--bg)'; emiEl.style.color = 'var(--t3)';
    intEl.readOnly = false; intEl.style.background = ''; intEl.style.color = '';
    prEl.readOnly = false; prEl.style.background = ''; prEl.style.color = '';
    instLive();
  } else {
    emiEl.readOnly = false; emiEl.style.background = ''; emiEl.style.color = '';
    intEl.readOnly = true; intEl.style.background = 'var(--bg)'; intEl.style.color = 'var(--t3)';
    prEl.readOnly = true; prEl.style.background = 'var(--bg)'; prEl.style.color = 'var(--t3)';
    instEmiLive();
  }
}

function instLive() {
  const i = parseFloat(document.getElementById('editInstInterest').value) || 0;
  const p = parseFloat(document.getElementById('editInstPrinc').value) || 0;
  const emi = Math.round((i + p) * 100) / 100;
  document.getElementById('editInstAmt').value = emi.toFixed(2);
  document.getElementById('editInstPreview').innerHTML = 'EMI = ' + i.toFixed(2) + ' + ' + p.toFixed(2) + ' = <strong>' + emi.toFixed(2) + '</strong>';
}

function instEmiLive() {
  const i = parseFloat(document.getElementById('editInstInterest').value) || 0;
  const emi = parseFloat(document.getElementById('editInstAmt').value) || 0;
  const p = Math.round((emi - i) * 100) / 100;
  const el = document.getElementById('editInstPreview');
  el.innerHTML = 'Principal = <strong>' + p.toFixed(2) + '</strong>' +
    (p < 0 ? ' <span style="color:var(--red)">(EMI less than interest)</span>' : '');
}

async function doEditInstallment(instId, emiId) {
  const auto = document.getElementById('instAutoEmi').checked;
  const interest_component = parseFloat(document.getElementById('editInstInterest').value) || 0;
  const emi_amount = parseFloat(document.getElementById('editInstAmt').value);
  if (!emi_amount || emi_amount <= 0) { toast('Enter a valid amount', 'warning'); return; }
  let principal_component;
  if (auto) {
    principal_component = parseFloat(document.getElementById('editInstPrinc').value) || 0;
  } else {
    principal_component = Math.round((emi_amount - interest_component) * 100) / 100;
    if (principal_component < 0) { toast('EMI cannot be less than interest (' + fmtCur(interest_component) + ')', 'error'); return; }
  }
  const r = await api('/api/emi/installments/' + instId + '/components', { method: 'PUT', body: { emi_amount, interest_component, principal_component } });
  if (r?.success) {
    closeModal();
    toast('Installment updated', 'success');
    _emiExpandedId = emiId;
    await reRenderEmiCard(emiId);
  } else toast(r?.error || 'Failed', 'error');
}

// â”€â”€ Bulk edit all unpaid installments â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function showBulkEditModal(emiId, currentAmt, unpaidCount) {
  showModal(
    '<div class="modal-title">Bulk Edit EMI Amount</div>' +
    '<p style="color:var(--t2);font-size:13px;margin-bottom:4px">Set a single EMI amount for all <strong>' + unpaidCount + ' unpaid</strong> installments.</p>' +
    '<p style="color:var(--t3);font-size:12px;margin-bottom:16px">Already paid installments will not be affected.</p>' +
    '<label class="fl">New EMI Amount (&#8377;)<input class="fi" type="number" id="bulkInstAmt" value="' + currentAmt + '" step="0.01" min="1"></label>' +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doBulkEditInstallment(' + emiId + ')">Apply to All Unpaid</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>'
  );
}

async function doBulkEditInstallment(emiId) {
  const emi_amount = parseFloat(document.getElementById('bulkInstAmt').value);
  if (!emi_amount || emi_amount <= 0) { toast('Enter a valid amount', 'warning'); return; }
  const r = await api('/api/emi/records/' + emiId + '/bulk-amount', { method: 'PUT', body: { emi_amount } });
  if (r?.success) {
    closeModal();
    toast('All unpaid installments updated', 'success');
    _emiExpandedId = emiId;
    await reRenderEmiCard(emiId);
  } else toast(r?.error || 'Failed', 'error');
}

// â”€â”€ Edit EMI record info (name, desc, tag) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function showEditEmiInfoModal(emiId) {
  const rec = (_emiRecords || []).find(x => String(x.id) === String(emiId))
    || (_friendEmiRecords || []).find(x => String(x.id) === String(emiId));
  if (!rec) return;
  showModal(
    '<div class="modal-title">Edit EMI Info</div>' +
    '<div class="fg">' +
    '<label class="fl" style="flex:2">Loan Name<input class="fi" type="text" id="editEmiName" value="' + escHtml(rec.name) + '"></label>' +
    '<label class="fl">Tag / Group<input class="fi" type="text" id="editEmiTag" value="' + escHtml(rec.tag || '') + '"></label>' +
    '</div>' +
    (rec.for_friend
      ? '<div class="fg" style="margin-top:8px">' +
        '<label class="fl">Friend<input class="fi" type="text" id="editEmiFriend" value="' + escHtml(rec.friend_name || '') + '"></label>' +
        '<label class="fl">Friend\'s WhatsApp<input class="fi" type="tel" inputmode="tel" id="editEmiPhone" placeholder="10-digit mobile (optional)" value="' + escHtml(rec.friend_phone || '') + '"></label>' +
        '</div>'
      : '') +
    '<label class="fl" style="margin-top:8px">Description<input class="fi" type="text" id="editEmiDesc" value="' + escHtml(rec.description || '') + '"></label>' +
    (rec.for_friend ? '' :
    '<label class="fl" style="flex-direction:row;align-items:center;gap:8px;margin-top:12px">' +
    '<input type="checkbox" id="editEmiPlannerAdvance" ' + (rec.planner_advance_month ? 'checked' : '') + ' style="width:auto;margin:0">' +
    '<span>Show next month\'s EMI one month earlier in Planner</span></label>') +
    '<div style="display:flex;gap:8px;margin-top:16px">' +
    '<button class="btn btn-p" onclick="doEditEmiInfo(' + emiId + ')">Save</button>' +
    '<button class="btn btn-g" onclick="closeModal()">Cancel</button>' +
    '</div>'
  );
}

async function doEditEmiInfo(emiId) {
  const name = document.getElementById('editEmiName').value.trim();
  if (!name) { toast('Name is required', 'warning'); return; }
  const tag = document.getElementById('editEmiTag').value.trim();
  const description = document.getElementById('editEmiDesc').value.trim();
  const body = { name, tag, description };
  const plannerEl = document.getElementById('editEmiPlannerAdvance');
  if (plannerEl) body.planner_advance_month = plannerEl.checked ? 1 : 0;
  const friendEl = document.getElementById('editEmiFriend');
  if (friendEl) {
    body.friend_name = friendEl.value.trim();
    if (!body.friend_name) { toast('Friend name is required', 'warning'); return; }
    const digits = (document.getElementById('editEmiPhone')?.value || '').replace(/\D/g, '');
    if (digits && digits.length < 10) { toast('WhatsApp number looks too short', 'warning'); return; }
    body.friend_phone = digits;
  }
  const r = await api('/api/emi/records/' + emiId, { method: 'PUT', body });
  if (r?.success) {
    closeModal();
    toast('Updated', 'success');
    if (currentTab === 'friendemis') await friendEmiRefresh();
    else if (currentTab === 'emitracker') await emiTrackerRefresh();
    else await loadEmiTracker();
  } else toast(r?.error || 'Failed', 'error');
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// CREDIT CARDS
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

let _ccCards = [];
let _ccSelectedCardId = null;
let _ccView = 'current'; // 'current' | 'history' | 'monthly' | 'yearly'
let _ccYearFilter = new Date().getFullYear();
let _ccMonthlyYear = new Date().getFullYear();
let _ccHistoryCycles = [];
let _ccBillMatchState = { cycleId: null, result: null, loading: false };
let _ccRepairState = { cardId: null, loading: false };

function _sameId(a, b) {
  return a != null && b != null && String(a) === String(b);
}

function _findCcCardById(cardId) {
  return (_ccCards || []).find((card) => _sameId(card.id, cardId)) || null;
}

function _findCcTxnInCycles(cycles, txnId) {
  for (const cycle of (cycles || [])) {
    const txn = (cycle.txns || []).find((item) => _sameId(item.id, txnId));
    if (txn) return { cycle, txn };
  }
  return null;
}

// Credit card page UI lives in public/js/credit-cards.js (loaded after this file).

function renderCcBillMatchResult(result) {
  const summary = result?.summary || {};
  const matches = Array.isArray(result?.matches) ? result.matches : [];
  const statementOnly = Array.isArray(result?.statement_only) ? result.statement_only : [];
  const appOnly = Array.isArray(result?.app_only) ? result.app_only : [];
  const notes = String(result?.notes || '').trim();

  const matchRows = matches.length
    ? matches.map((item) => `
        <tr>
          <td>${fmtDate(item?.statement?.txn_date)}</td>
          <td>${escHtml(item?.statement?.description || '-')}</td>
          <td class="td-m">${fmtCur(item?.statement?.amount || 0)}</td>
          <td>${fmtDate(item?.app_transaction?.txn_date)}</td>
          <td>${escHtml(item?.app_transaction?.description || '-')}</td>
          <td class="td-m">${fmtCur(item?.app_transaction?.amount || 0)}</td>
          <td><span style="font-size:11px;font-weight:700;color:${item?.confidence === 'high' ? 'var(--green)' : item?.confidence === 'low' ? 'var(--amber)' : 'var(--em)'}">${escHtml(String(item?.confidence || 'medium').toUpperCase())}</span><div style="font-size:11px;color:var(--t3);margin-top:2px">${escHtml(item?.reason || '')}</div></td>
        </tr>
      `).join('')
    : '<tr><td colspan="7" style="text-align:center;color:var(--t3);padding:16px">No matched transactions found.</td></tr>';

  const statementOnlyRows = statementOnly.length
    ? statementOnly.map((item) => `
        <tr>
          <td>${fmtDate(item.txn_date)}</td>
          <td>${escHtml(item.description || '-')}</td>
          <td class="td-m">${fmtCur(item.amount || 0)}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="3" style="text-align:center;color:var(--t3);padding:16px">Everything from the statement found a match.</td></tr>';

  const appOnlyRows = appOnly.length
    ? appOnly.map((item) => `
        <tr>
          <td>${fmtDate(item.txn_date)}</td>
          <td>${escHtml(item.description || '-')}</td>
          <td class="td-m">${fmtCur(item.amount || 0)}</td>
        </tr>
      `).join('')
    : '<tr><td colspan="3" style="text-align:center;color:var(--t3);padding:16px">Every app transaction found a statement match.</td></tr>';

  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:14px 0">
      <div class="card" style="padding:12px"><div style="font-size:11px;color:var(--t3)">Matched</div><div style="font-size:22px;font-weight:800">${summary.matched_count || 0}</div><div style="font-size:12px;color:var(--t2)">${fmtCur(summary.matched_amount || 0)}</div></div>
      <div class="card" style="padding:12px"><div style="font-size:11px;color:var(--t3)">Statement Rows</div><div style="font-size:22px;font-weight:800">${summary.statement_count || 0}</div><div style="font-size:12px;color:var(--t2)">${fmtCur(summary.statement_amount || 0)}</div></div>
      <div class="card" style="padding:12px"><div style="font-size:11px;color:var(--t3)">App Rows</div><div style="font-size:22px;font-weight:800">${summary.app_count || 0}</div><div style="font-size:12px;color:var(--t2)">${fmtCur(summary.app_amount || 0)}</div></div>
      <div class="card" style="padding:12px"><div style="font-size:11px;color:var(--t3)">Not Matched</div><div style="font-size:22px;font-weight:800">${(summary.statement_only_count || 0) + (summary.app_only_count || 0)}</div><div style="font-size:12px;color:var(--t2)">${summary.statement_only_count || 0} statement · ${summary.app_only_count || 0} app</div></div>
    </div>
    ${notes ? `<div style="font-size:12px;color:var(--t2);margin-bottom:12px;background:var(--bg2);border-radius:10px;padding:10px">${escHtml(notes)}</div>` : ''}
    <div style="font-size:14px;font-weight:700;margin:14px 0 8px">Matched Transactions</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Statement Date</th><th>Statement Detail</th><th class="td-m">Statement Amount</th><th>App Date</th><th>App Detail</th><th class="td-m">App Amount</th><th>Why</th></tr></thead>
      <tbody>${matchRows}</tbody>
    </table></div>
    <div style="font-size:14px;font-weight:700;margin:14px 0 8px">Statement Rows Not Matched</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Detail</th><th class="td-m">Amount</th></tr></thead>
      <tbody>${statementOnlyRows}</tbody>
    </table></div>
    <div style="font-size:14px;font-weight:700;margin:14px 0 8px">App Rows Not Matched</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Date</th><th>Detail</th><th class="td-m">Amount</th></tr></thead>
      <tbody>${appOnlyRows}</tbody>
    </table></div>
  `;
}

// â”€â”€ "Add to Credit Card" helper (called from expense/split/trip forms) â”€â”€
async function getCcCardsForForm() {
  if (_ccCards.length === 0) {
    const data = await api('/api/cc/cards');
    _ccCards = data?.cards || [];
  }
  return _ccCards;
}

// Per-item CC section for split form (shown inline in add-item form)
function _buildDivCcSection(existingCcInfo) {
  const cards = _ccCards;
  if (!cards.length) return '';
  const opts = cards.map(c =>
    `<option value="${c.id}" data-disc="${c.default_discount_pct}" ${existingCcInfo?.cardId === c.id ? 'selected' : ''}>${escHtml(c.card_name)} (${escHtml(c.bank_name)} **${escHtml(c.last4)})</option>`
  ).join('');
  const firstDisc = existingCcInfo?.discountPct ?? (cards[0]?.default_discount_pct || 0);
  const checked = existingCcInfo ? 'checked' : '';
  return `<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:12px">
    <label class="fc" style="margin-bottom:8px"><input type="checkbox" id="divCcCheck" ${checked} onchange="divCcToggle()"><span style="font-weight:600">Charge full amount to my Credit Card</span></label>
    <div id="divCcSection" style="${checked ? '' : 'display:none'}">
      <div class="fg" style="margin-top:8px">
        <label class="fl">Card<select class="fi" id="divCcCard" onchange="divCcCardChanged()">${opts}</select></label>
        <label class="fl">Discount %<input class="fi" type="number" step="0.1" id="divCcDisc" value="${firstDisc}" min="0" max="100" oninput="divCcPreview()"></label>
      </div>
      <div id="divCcPreview" style="font-size:12px;color:var(--t2);margin-top:2px"></div>
    </div>
  </div>`;
}

function divCcToggle() {
  const show = document.getElementById('divCcCheck')?.checked;
  const sec = document.getElementById('divCcSection');
  if (sec) sec.style.display = show ? '' : 'none';
  if (show) divCcPreview();
}

function divCcCardChanged() {
  const sel = document.getElementById('divCcCard');
  const disc = parseFloat(sel?.selectedOptions[0]?.dataset?.disc || 0);
  const discEl = document.getElementById('divCcDisc');
  if (discEl) discEl.value = disc;
  divCcPreview();
}

function divCcPreview() {
  const amt = parseFloat(document.getElementById('dAmount')?.value) || 0;
  const disc = parseFloat(document.getElementById('divCcDisc')?.value) || 0;
  const discAmt = Math.round(amt * disc / 100 * 100) / 100;
  const net = Math.round(amt * 100) / 100;
  const el = document.getElementById('divCcPreview');
  if (el && amt) el.innerHTML = `Full amount charged to card: <strong style="color:var(--em)">${fmtCur(net)}</strong> &nbsp;|&nbsp; Discount shown: <strong style="color:var(--green)">${fmtCur(discAmt)}</strong>`;
  else if (el) el.innerHTML = '';
}

function ccFormSection(existingLink = null) {
  const cards = _ccCards;
  if (!cards.length) return '';
  const opts = cards.map(c =>
    `<option value="${c.id}" data-disc="${c.default_discount_pct}" ${existingLink?.card_id == c.id ? 'selected' : ''}>${escHtml(c.card_name)} (${escHtml(c.bank_name)} **${escHtml(c.last4)})</option>`
  ).join('');
  const firstDisc = existingLink?.discount_pct ?? (cards[0]?.default_discount_pct || 0);
  const checked = existingLink ? 'checked' : '';
  return `<div style="border-top:1px solid var(--border);margin-top:14px;padding-top:14px">
    <label class="fc" style="margin-bottom:8px"><input type="checkbox" id="ccLink" ${checked} onchange="toggleCcLinkSection()"><span style="font-weight:600">Also charge to Credit Card</span></label>
    <div id="ccLinkSection" style="${checked ? '' : 'display:none'}">
      <div class="fg">
        <label class="fl">Card<select class="fi" id="ccLinkCard" onchange="ccLinkCardChanged()">${opts}</select></label>
        <label class="fl">Discount %<input class="fi" type="number" step="0.1" id="ccLinkDisc" value="${firstDisc}" min="0" max="100" oninput="ccLinkPreview()"></label>
      </div>
      <div id="ccLinkPreview" style="font-size:12px;color:var(--t2);margin-top:2px"></div>
    </div>
  </div>`;
}

function toggleCcLinkSection() {
  const show = document.getElementById('ccLink')?.checked;
  const sec = document.getElementById('ccLinkSection');
  if (sec) sec.style.display = show ? '' : 'none';
  if (show) ccLinkPreview();
}

function ccLinkCardChanged() {
  const sel = document.getElementById('ccLinkCard');
  const disc = parseFloat(sel?.selectedOptions[0]?.dataset?.disc || 0);
  const discEl = document.getElementById('ccLinkDisc');
  if (discEl) discEl.value = disc;
  ccLinkPreview();
}

function ccLinkPreview() {
  const amtEl = document.getElementById('eAmount') || document.getElementById('teAmount') || document.getElementById('dAmount') || document.getElementById('ctAmt');
  const amt = parseFloat(amtEl?.value) || 0;
  const disc = parseFloat(document.getElementById('ccLinkDisc')?.value) || 0;
  const discAmt = Math.round(amt * disc / 100 * 100) / 100;
  const net = Math.round(amt * 100) / 100;
  const el = document.getElementById('ccLinkPreview');
  if (el && amt) el.innerHTML = `Charged to card: <strong style="color:var(--em)">${fmtCur(net)}</strong> &nbsp;|&nbsp; Discount shown: <strong style="color:var(--green)">${fmtCur(discAmt)}</strong>`;
  else if (el) el.innerHTML = '';
}

async function saveCcLinkIfChecked(description, amount, txnDate, source, sourceId) {
  if (!document.getElementById('ccLink')?.checked) return;
  const cardId = parseInt(document.getElementById('ccLinkCard')?.value);
  const discPct = parseFloat(document.getElementById('ccLinkDisc')?.value) || 0;
  if (!cardId || !amount) return;
  await api('/api/cc/txns', { method: 'POST', body: {
    card_id: cardId, txn_date: txnDate, description, amount, discount_pct: discPct,
    source: source || 'manual', source_id: sourceId || null,
  }});
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// BANK ACCOUNTS
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

let _bankAccounts = [];

function _findBankAccountById(id) {
  return (_bankAccounts || []).find((account) => account?.id != null && id != null && String(account.id) === String(id)) || null;
}

async function loadBankAccounts() {
  document.getElementById('main').innerHTML = '<div class="tab-content"><div style="color:var(--t3);padding:40px;text-align:center">Loadingâ€¦</div></div>';
  try {
    const [data, fixedDepositData] = await Promise.all([
      api('/api/banks'),
      api('/api/fixed-deposits').catch(() => ({ fixed_deposits: [], people: [], totals: { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 } })),
    ]);
    _bankAccounts = data?.accounts || [];
    _fixedDeposits = fixedDepositData?.fixed_deposits || [];
    _fixedDepositPeople = fixedDepositData?.people || [];
    _fixedDepositTotals = fixedDepositData?.totals || { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 };
    _fixedDepositPage = 1;
    renderBankAccounts();
  } catch (error) {
    console.error('loadBankAccounts failed', error);
    _bankAccounts = [];
    _fixedDeposits = [];
    _fixedDepositPeople = [];
    _fixedDepositTotals = { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 };
    _fixedDepositPage = 1;
    document.getElementById('main').innerHTML = '<div class="tab-content"><div style="color:var(--em);padding:40px;text-align:center">Could not load bank accounts.</div></div>';
  }
}

function renderBankAccounts() {
  const accounts = _bankAccounts;
  const totalBal   = accounts.reduce((s, a) => s + a.balance, 0);
  const totalMin   = accounts.reduce((s, a) => s + a.min_balance, 0);
  const spendable  = totalBal - totalMin;

  const statBar = `
    <div class="bank-summary-bar">
      <div class="bank-stat"><div class="lbl">Total Balance</div><div class="val">${fmtCur(totalBal)}</div></div>
      <div class="bank-stat"><div class="lbl">Locked (Min Balance)</div><div class="val red">${fmtCur(totalMin)}</div></div>
      <div class="bank-stat"><div class="lbl">Spendable</div><div class="val green">${fmtCur(spendable)}</div></div>
      <div class="bank-stat"><div class="lbl">Accounts</div><div class="val">${accounts.length}</div></div>
    </div>`;

  const grid = accounts.length
    ? accounts.map(a => {
        const spnd = a.balance - a.min_balance;
        const typeLabel = { savings: 'Savings', current: 'Current', salary: 'Salary' }[a.account_type] || a.account_type;
        return `<div class="bank-card${a.is_default ? ' bank-card-default' : ''}" id="bankCard_${a.id}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <div class="bank-card-name">${escHtml(a.bank_name)}${a.account_name ? ' â€” ' + escHtml(a.account_name) : ''}
                ${a.is_default ? '<span class="bank-default-badge">Default</span>' : ''}
              </div>
              <div class="bank-card-type">${typeLabel}</div>
            </div>
          </div>
          <div class="bank-card-balance-wrap" id="bankBalWrap_${a.id}" onclick="startBalanceEdit(${a.id}, ${a.balance})" title="Click to edit balance">
            <div class="bank-card-balance bank-bal-display" id="bankBalDisplay_${a.id}">${fmtCur(a.balance)}</div>
            <span class="bank-bal-edit-hint">Edit</span>
          </div>
          <div class="bank-card-spendable" id="bankSpend_${a.id}">Spendable: ${fmtCur(Math.max(0, spnd))}</div>
          <div class="bank-card-minbal">Min. balance locked: ${fmtCur(a.min_balance)}</div>
          <div class="bank-card-actions">
            <button class="btn btn-p btn-sm" onclick="showBankAddAmount(${a.id})">+ Add amount</button>
            <button class="btn btn-s btn-sm" onclick="showBankModal(${a.id})">Edit</button>
            <button class="btn btn-s btn-sm" onclick="showBankHistoryModal(${a.id})">History</button>
            ${!a.is_default ? `<button class="btn btn-sm" style="border:1px solid var(--acc);background:transparent;color:var(--acc)" onclick="setDefaultBank(${a.id})">Set Default</button>` : ''}
            <button class="btn-d" onclick="deleteBankAccount(${a.id})">Delete</button>
          </div>
        </div>`;
      }).join('')
    : `<div style="color:var(--t3);text-align:center;padding:40px;background:var(--white);border-radius:16px;border:2px dashed var(--border);grid-column:1/-1">
        <div style="font-size:32px;margin-bottom:12px">Bank</div>
        <div style="font-weight:600;margin-bottom:6px">No bank accounts added yet</div>
        <div style="font-size:13px">Click "Add Account" to track your balances</div>
      </div>`;

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div class="summary-card" style="margin-bottom:20px">
        <div class="summary-top">
          <div>
            <div class="summary-label">TOTAL SPENDABLE BALANCE</div>
            <div class="summary-amount">${fmtCur(spendable)}</div>
            <div class="summary-words">${amountWords(spendable)}</div>
          </div>
          <div class="count-box"><div class="num">${accounts.length}</div><div class="lbl">accounts</div></div>
        </div>
      </div>
      ${statBar}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <div style="font-size:16px;font-weight:700">My Bank Accounts</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-s btn-sm" onclick="showBankTransferModal()">Transfer</button>
          <button class="btn btn-p btn-sm" onclick="showBankModal()">+ Add Account</button>
        </div>
      </div>
      <div class="bank-grid">${grid}</div>
    </div>`;
}

function renderBankAccountsPageView() {
  const accounts = _bankAccounts;
  const totalBal = accounts.reduce((s, a) => s + a.balance, 0);
  const totalMin = accounts.reduce((s, a) => s + a.min_balance, 0);
  const spendable = totalBal - totalMin;

  const statBar = `
    <div class="bank-summary-bar">
      <div class="bank-stat"><div class="lbl">Total Balance</div><div class="val">${fmtCur(totalBal)}</div></div>
      <div class="bank-stat"><div class="lbl">Locked (Min Balance)</div><div class="val red">${fmtCur(totalMin)}</div></div>
      <div class="bank-stat"><div class="lbl">Spendable</div><div class="val green">${fmtCur(spendable)}</div></div>
      <div class="bank-stat"><div class="lbl">Accounts</div><div class="val">${accounts.length}</div></div>
    </div>`;

  const grid = accounts.length
    ? accounts.map((a) => {
        const spnd = a.balance - a.min_balance;
        const typeLabel = { savings: 'Savings', current: 'Current', salary: 'Salary' }[a.account_type] || a.account_type;
        return `<div class="bank-card${a.is_default ? ' bank-card-default' : ''}" id="bankCard_${a.id}" onclick="showBankModal(${a.id})" style="cursor:pointer">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <div class="bank-card-name">${escHtml(a.bank_name)}${a.account_name ? ' - ' + escHtml(a.account_name) : ''}
                ${a.is_default ? '<span class="bank-default-badge">Default</span>' : ''}
              </div>
              <div class="bank-card-type">${typeLabel}</div>
            </div>
          </div>
          <div class="bank-card-balance-wrap" id="bankBalWrap_${a.id}" onclick="stopEvent(event);startBalanceEdit(${a.id}, ${a.balance})" title="Click to edit balance">
            <div class="bank-card-balance bank-bal-display" id="bankBalDisplay_${a.id}">${fmtCur(a.balance)}</div>
            <span class="bank-bal-edit-hint">Edit</span>
          </div>
          <div class="bank-card-spendable" id="bankSpend_${a.id}">Spendable: ${fmtCur(Math.max(0, spnd))}</div>
          <div class="bank-card-minbal">Min. balance locked: ${fmtCur(a.min_balance)}</div>
          <div class="bank-card-actions" onclick="stopEvent(event)">
            <button class="btn btn-p btn-sm" onclick="showBankAddAmount(${a.id})">+ Add amount</button>
            <button class="btn btn-s btn-sm" onclick="showBankModal(${a.id})">Edit</button>
            <button class="btn btn-s btn-sm" onclick="showBankHistoryModal(${a.id})">History</button>
            ${!a.is_default ? `<button class="btn btn-sm" style="border:1px solid var(--acc);background:transparent;color:var(--acc)" onclick="setDefaultBank(${a.id})">Set Default</button>` : ''}
            <button class="btn-d" onclick="deleteBankAccount(${a.id})">Delete</button>
          </div>
        </div>`;
      }).join('')
    : `<div style="color:var(--t3);text-align:center;padding:40px;background:var(--white);border-radius:16px;border:2px dashed var(--border);grid-column:1/-1">
        <div style="font-size:32px;margin-bottom:12px">Bank</div>
        <div style="font-weight:600;margin-bottom:6px">No bank accounts added yet</div>
        <div style="font-size:13px">Click "Add Account" to track your balances</div>
      </div>`;

  const fdRows = fixedDepositFilteredRows();
  const fdPageState = fixedDepositPageState(fdRows);
  const fdTotals = fdRows.reduce((acc, item) => {
    acc.amount_deposited += Number(item.amount_deposited || 0);
    acc.maturity_amount += Number(item.maturity_amount || 0);
    acc.interest_amount += Number(item.interest_amount || 0);
    acc.count += 1;
    if (String(item.status || '').toLowerCase() === 'expired') acc.expired += 1;
    else acc.ongoing += 1;
    return acc;
  }, { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 });
  const fdPeopleOptions = ['all', ...(_fixedDepositPeople || [])]
    .map((person) => `<option value="${escHtml(person)}" ${String(person) === String(_fixedDepositPersonFilter) ? 'selected' : ''}>${escHtml(person === 'all' ? 'All people' : person)}</option>`)
    .join('');
  const fdTableRows = fdRows.length ? fdRows.map((item) => `
    <tr>
      <td style="padding:6px 8px;width:94px">
        <div style="display:flex;gap:2px;justify-content:flex-start;white-space:nowrap">
          <button class="btn-d" style="color:var(--green);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="renewFixedDeposit(${item.id})" title="Renew FD" aria-label="Renew FD">${fixedDepositActionIcon('renew')}</button>
          <button class="btn-d" style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="showFixedDepositModal(${item.id})" title="Edit FD" aria-label="Edit FD">${fixedDepositActionIcon('edit')}</button>
          <button class="btn-d" style="color:var(--em);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="deleteFixedDeposit(${item.id})" title="Delete FD" aria-label="Delete FD">${fixedDepositActionIcon('delete')}</button>
        </div>
      </td>
      <td style="padding:6px 8px;width:102px">${fixedDepositStatusChip(item.status)}</td>
      <td style="padding:8px 10px">${escHtml(item.person_name || '-')}</td>
      <td style="padding:8px 10px">${escHtml(item.bank_name || '-')}</td>
      <td style="padding:8px 10px;font-family:var(--mono)">${escHtml(item.fd_number || '-')}</td>
      <td style="padding:8px 10px;text-align:right">${Number(item.interest_rate || 0).toFixed(2)}%</td>
      <td style="padding:8px 10px">${escHtml(item.deposit_date || '-')}</td>
      <td style="padding:8px 10px">${escHtml(item.maturity_date || '-')}</td>
      <td style="padding:8px 10px;text-align:right;font-weight:600">${fmtCur(item.amount_deposited || 0)}</td>
      <td style="padding:8px 10px;text-align:right;font-weight:600">${fmtCur(item.maturity_amount || 0)}</td>
      <td style="padding:8px 10px;text-align:right">${fmtCur(item.interest_amount || 0)}</td>
      <td style="padding:8px 10px;font-size:12px">${item.notify_enabled || item.email_enabled ? `${Number(item.reminder_days_before || 0)}d before · ${escHtml(String(item.reminder_frequency || 'once'))}` : 'Off'}</td>
    </tr>`).join('') : '<tr><td colspan="12" style="text-align:center;color:var(--t3);padding:18px">No fixed deposits match these filters yet.</td></tr>';

  if (_showBankFixedDepositsPanel) {
    document.getElementById('main').innerHTML = `
      <div class="tab-content">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
          <div style="display:flex;align-items:center;gap:12px">
            <button class="btn btn-s btn-sm" onclick="toggleBankFixedDepositsPanel(false)">← Back</button>
            <div>
              <div style="font-size:20px;font-weight:800;color:var(--t1)">Fixed Deposits</div>
              <div style="font-size:13px;color:var(--t3)">${fdTotals.count} FDs · Deposited ${fmtCur(fdTotals.amount_deposited || 0)} · Interest ${fmtCur(fdTotals.interest_amount || 0)}</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-s btn-sm" onclick="downloadFixedDepositsPdf()">PDF</button>
            <button class="btn btn-s btn-sm" onclick="showFixedDepositImportModal()">Import Excel</button>
            <button class="btn btn-p btn-sm" onclick="showFixedDepositModal()">+ Add FD</button>
          </div>
        </div>
        <div class="summary-card" style="margin-bottom:18px">
          <div class="summary-top">
            <div>
              <div class="summary-label">FIXED DEPOSITS</div>
              <div class="summary-amount">${fmtCur(fdTotals.maturity_amount || 0)}</div>
              <div class="summary-words">${fdTotals.count} FDs · Deposited ${fmtCur(fdTotals.amount_deposited || 0)} · Interest ${fmtCur(fdTotals.interest_amount || 0)}</div>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <div class="count-box"><div class="num">${fdTotals.ongoing}</div><div class="lbl">ongoing</div></div>
              <div class="count-box" style="background:#fff1f1;border:1px solid #f0b8b8;box-shadow:none">
                <div class="num" style="color:#c72626">${fdTotals.expired}</div>
                <div class="lbl" style="color:#a61b1b;opacity:1">expired</div>
              </div>
            </div>
          </div>
        </div>
        <div class="card" style="padding:14px;margin-bottom:16px">
          ${fixedDepositFilterControlsHtml(fdPeopleOptions)}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr>
              <th style="width:94px">Action</th>
              <th style="width:102px">Status</th>
              <th>Person</th>
              <th>Bank</th>
              <th>FD No.</th>
              <th style="text-align:right">Rate</th>
              <th>Deposit</th>
              <th>Maturity</th>
              <th style="text-align:right">Deposited</th>
              <th style="text-align:right">Matured</th>
              <th style="text-align:right">Interest</th>
              <th>Reminder</th>
            </tr></thead>
            <tbody>${fdTableRows}</tbody>
          </table>
        </div>
        ${fixedDepositPaginationHtml(fdPageState)}
      </div>`;
    repairMojibakeInNode(document.getElementById('main'));
    return;
  }

  const fdTile = `
    <div class="bank-card" style="cursor:pointer" onclick="toggleBankFixedDepositsPanel(true)">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div>
          <div class="bank-card-name">Fixed Deposits</div>
          <div class="bank-card-type">${fdTotals.count} FDs</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
          <span style="padding:6px 10px;border-radius:999px;background:#eef9f1;color:#1f7a45;border:1px solid #c7e8d2;font-size:12px;font-weight:700">${fdTotals.ongoing} ongoing</span>
          <span style="padding:6px 10px;border-radius:999px;background:#fff1f1;color:#c72626;border:1px solid #f0b8b8;font-size:12px;font-weight:700">${fdTotals.expired} expired</span>
        </div>
      </div>
      <div class="bank-card-balance" style="margin-top:20px">${fmtCur(fdTotals.maturity_amount || 0)}</div>
      <div class="bank-card-spendable">Deposited: ${fmtCur(fdTotals.amount_deposited || 0)}</div>
      <div class="bank-card-minbal">Interest: ${fmtCur(fdTotals.interest_amount || 0)}</div>
      <div class="bank-card-actions" onclick="stopEvent(event)">
        <button class="btn btn-s btn-sm" onclick="toggleBankFixedDepositsPanel(true)">Open FDs</button>
        <button class="btn btn-p btn-sm" onclick="showFixedDepositModal()">+ Add FD</button>
      </div>
    </div>`;

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div class="summary-card" style="margin-bottom:20px">
        <div class="summary-top">
          <div>
            <div class="summary-label">TOTAL SPENDABLE BALANCE</div>
            <div class="summary-amount">${fmtCur(spendable)}</div>
            <div class="summary-words">${amountWords(spendable)}</div>
          </div>
          <div class="count-box"><div class="num">${accounts.length}</div><div class="lbl">accounts</div></div>
        </div>
      </div>
      ${statBar}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <div style="font-size:16px;font-weight:700">My Bank Accounts</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-s btn-sm" onclick="showBankTransferModal()">Transfer</button>
          <button class="btn btn-p btn-sm" onclick="showBankModal()">+ Add Account</button>
        </div>
      </div>
      <div class="bank-grid">${grid}</div>
      <div class="bank-grid" style="margin-top:18px">${fdTile}</div>
    </div>`;
  repairMojibakeInNode(document.getElementById('main'));
}

function showBankModal(id) {
  const a = id ? (_findBankAccountById(id) || { bank_name: '', account_name: '', account_type: 'savings', balance: '', min_balance: '' }) : { bank_name: '', account_name: '', account_type: 'savings', balance: '', min_balance: '' };
  openModal(id ? 'Edit Bank Account' : 'Add Bank Account', `
    <div class="fg">
      <label class="fl">Bank Name *<input class="fi" id="baBank" value="${escHtml(a.bank_name)}" placeholder="e.g. HDFC, SBI, ICICI"></label>
      <label class="fl">Account Name<input class="fi" id="baName" value="${escHtml(a.account_name || '')}" placeholder="e.g. Primary Savings"></label>
      <label class="fl">Account Type<select class="fi" id="baType">
        <option value="savings" ${a.account_type==='savings'?'selected':''}>Savings</option>
        <option value="current" ${a.account_type==='current'?'selected':''}>Current</option>
        <option value="salary" ${a.account_type==='salary'?'selected':''}>Salary</option>
      </select></label>
      <label class="fl">Current Balance (&#8377;) *<input class="fi" type="number" step="0.01" id="baBal" value="${a.balance || ''}" placeholder="0.00"></label>
      <label class="fl">Minimum Balance (&#8377;)<input class="fi" type="number" step="0.01" id="baMin" value="${a.min_balance || ''}" placeholder="0.00">
        <span style="font-size:11px;color:var(--t3);margin-top:3px;display:block">Amount you cannot spend (locked by bank)</span>
      </label>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveBankAccount(${id || 'null'})">${id ? 'Update' : 'Add Account'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

function showBankTransferModal(sourceId = null) {
  const accounts = _bankAccounts || [];
  if (accounts.length < 2) {
    toast('Add at least two bank accounts to transfer money', 'warning');
    return;
  }
  const defaultSource = _findBankAccountById(sourceId) || accounts.find((account) => account.is_default) || accounts[0];
  const defaultTarget = accounts.find((account) => Number(account.id) !== Number(defaultSource?.id)) || accounts[1];
  const opts = accounts.map((account) => `<option value="${account.id}">${escHtml(account.bank_name)}${account.account_name ? ` - ${escHtml(account.account_name)}` : ''} (${fmtCur(account.balance || 0)})</option>`).join('');
  bankPopup('transfer', 'Transfer Between Bank Accounts', `
    <div class="fg">
      <label class="fl">From Account
        <select class="fi" id="bankTransferFrom" onchange="previewBankTransferSpendable()">${opts}</select>
      </label>
      <label class="fl">To Account
        <select class="fi" id="bankTransferTo">${opts}</select>
      </label>
      <label class="fl">Amount (&#8377;)
        <input class="fi" type="number" step="0.01" min="0.01" id="bankTransferAmount" placeholder="0.00">
      </label>
      <label class="fl">Notes
        <input class="fi" id="bankTransferNotes" placeholder="Optional note for your reference">
      </label>
      <div id="bankTransferHint" style="font-size:12px;color:var(--t3)"></div>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveBankTransfer()">Transfer</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  document.getElementById('bankTransferFrom').value = String(defaultSource?.id || '');
  document.getElementById('bankTransferTo').value = String(defaultTarget?.id || '');
  previewBankTransferSpendable();
}

function previewBankTransferSpendable() {
  const fromId = document.getElementById('bankTransferFrom')?.value || '';
  const hint = document.getElementById('bankTransferHint');
  const source = _findBankAccountById(fromId);
  if (!hint || !source) return;
  const spendable = Math.max(0, Number(source.balance || 0) - Number(source.min_balance || 0));
  hint.textContent = `Available to transfer from this account: ${fmtCur(spendable)} (balance ${fmtCur(source.balance || 0)}, locked ${fmtCur(source.min_balance || 0)})`;
}

async function saveBankTransfer() {
  const from_bank_id = Number(document.getElementById('bankTransferFrom')?.value || 0);
  const to_bank_id = Number(document.getElementById('bankTransferTo')?.value || 0);
  const amount = Number(document.getElementById('bankTransferAmount')?.value || 0);
  const notes = String(document.getElementById('bankTransferNotes')?.value || '').trim();
  if (!(from_bank_id > 0)) { toast('Please choose the source account', 'warning'); return; }
  if (!(to_bank_id > 0)) { toast('Please choose the destination account', 'warning'); return; }
  if (from_bank_id === to_bank_id) { toast('Choose two different bank accounts', 'warning'); return; }
  if (!Number.isFinite(amount) || amount <= 0) { toast('Enter a valid transfer amount', 'warning'); return; }
  const result = await api('/api/banks/transfer', { method: 'POST', body: { from_bank_id, to_bank_id, amount, notes } });
  if (result?.success) {
    closeModal();
    toast('Transfer completed', 'success');
    loadBankAccounts();
  } else {
    toast(result?.error || 'Transfer failed', 'error');
  }
}

function _bankHistoryTypeLabel(entry = {}) {
  const type = String(entry.entry_type || '').trim();
  const labels = {
    opening_balance: 'Opening balance',
    balance_set: 'Balance edited',
    fund_added: 'Money added',
    fund_removed: 'Money removed',
    transfer_in: 'Transfer received',
    transfer_out: 'Transfer sent',
    bank_credit: 'Bank credit',
    bank_debit: 'Bank debit',
  };
  return labels[type] || (type ? type.replace(/_/g, ' ') : 'Balance change');
}

let _bankHistoryState = {
  bank: null,
  rows: [],
  filter: 'all',
  from: '',
  to: '',
};

function _bankHistoryFilterMatches(entry, filter = 'all') {
  const direction = String(entry?.direction || '').toLowerCase();
  const type = String(entry?.entry_type || '').toLowerCase();
  if (filter === 'credit') return direction === 'credit';
  if (filter === 'debit') return direction === 'debit';
  if (filter === 'transfer') return type === 'transfer_in' || type === 'transfer_out';
  return true;
}

function _bankHistoryEntryDate(entry) {
  const value = String(entry?.transaction_date || entry?.created_at || '');
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (match) return match[1];
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function _bankHistoryDateMatches(entry) {
  const date = _bankHistoryEntryDate(entry);
  if (!date) return true;
  if (_bankHistoryState.from && date < _bankHistoryState.from) return false;
  if (_bankHistoryState.to && date > _bankHistoryState.to) return false;
  return true;
}

function _bankHistoryFilteredRows() {
  return (_bankHistoryState.rows || []).filter((entry) =>
    _bankHistoryFilterMatches(entry, _bankHistoryState.filter) && _bankHistoryDateMatches(entry)
  );
}

function _bankHistoryTimeLabel(value) {
  if (!value) return '-';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return escHtml(fmtDate(value));
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return escHtml(String(value));
  return escHtml(dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }));
}

function renderBankHistoryModalBody() {
  const bank = _bankHistoryState.bank || null;
  const rows = _bankHistoryFilteredRows();
  const filter = _bankHistoryState.filter || 'all';
  const totals = rows.reduce((acc, entry) => {
    const amount = Number(entry?.amount || 0);
    const direction = String(entry?.direction || '').toLowerCase();
    const type = String(entry?.entry_type || '').toLowerCase();
    acc.count += 1;
    if (direction === 'credit') acc.credit += amount;
    else acc.debit += amount;
    if (type === 'opening_balance') acc.opening += amount;
    else if (type === 'fund_added') acc.added += amount;
    else if (type === 'fund_removed') acc.removed += amount;
    else if (type === 'transfer_in') acc.transferIn += amount;
    else if (type === 'transfer_out') acc.transferOut += amount;
    else acc.other += amount;
    return acc;
  }, { count: 0, credit: 0, debit: 0, opening: 0, added: 0, removed: 0, transferIn: 0, transferOut: 0, other: 0 });
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${[
          ['all', 'All'],
          ['credit', 'Credits'],
          ['debit', 'Debits'],
          ['transfer', 'Transfers'],
        ].map(([key, label]) => `
          <button class="chip ${filter === key ? 'active' : ''}" onclick="setBankHistoryFilter('${key}')">${label}</button>
        `).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-s btn-sm" onclick="downloadBankHistoryCsv()">CSV</button>
        <button class="btn btn-s btn-sm" onclick="downloadBankHistoryPdf()">PDF</button>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:12px">
      <label class="fl" style="margin:0">From
        <input class="fi" type="date" id="bankHistoryFromDate" value="${escHtml(_bankHistoryState.from || '')}" onchange="setBankHistoryDateRange(this.value, document.getElementById('bankHistoryToDate')?.value || '')">
      </label>
      <label class="fl" style="margin:0">To
        <input class="fi" type="date" id="bankHistoryToDate" value="${escHtml(_bankHistoryState.to || '')}" onchange="setBankHistoryDateRange(document.getElementById('bankHistoryFromDate')?.value || '', this.value)">
      </label>
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px">
      <div style="padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
        <div style="font-size:11px;color:var(--t3);text-transform:uppercase;font-weight:700">Entries</div>
        <div style="font-size:18px;font-weight:800;color:var(--t1)">${rows.length}</div>
      </div>
      <div style="padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
        <div style="font-size:11px;color:var(--t3);text-transform:uppercase;font-weight:700">Credits</div>
        <div style="font-size:18px;font-weight:800;color:var(--green)">${fmtCur(totals.credit)}</div>
      </div>
      <div style="padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
        <div style="font-size:11px;color:var(--t3);text-transform:uppercase;font-weight:700">Debits</div>
        <div style="font-size:18px;font-weight:800;color:var(--em)">${fmtCur(totals.debit)}</div>
      </div>
    </div>
    <div style="padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#f8fbf9;margin-bottom:12px;font-size:12px;color:var(--t2)">
      Opening ${fmtCur(totals.opening)} · Added ${fmtCur(totals.added)} · Removed ${fmtCur(totals.removed)} · Transfer In ${fmtCur(totals.transferIn)} · Transfer Out ${fmtCur(totals.transferOut)}${totals.other ? ` · Other ${fmtCur(totals.other)}` : ''}
    </div>
    ${rows.length ? `
      <div style="max-height:52vh;overflow:auto;border:1px solid var(--border);border-radius:14px">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Type</th>
              <th>Note</th>
              <th style="text-align:right">Amount</th>
              <th style="text-align:right">Balance After</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((entry) => {
              const isCredit = String(entry.direction || '').toLowerCase() === 'credit';
              const noteParts = [];
              if (entry.note) noteParts.push(escHtml(entry.note));
              if (entry.related_bank_name) {
                noteParts.push(`Other bank: ${escHtml(entry.related_bank_name)}${entry.related_account_name ? ` - ${escHtml(entry.related_account_name)}` : ''}`);
              }
              return `<tr>
                <td>${_bankHistoryTimeLabel(entry.transaction_date || entry.created_at)}</td>
                <td style="text-transform:capitalize">${escHtml(_bankHistoryTypeLabel(entry))}</td>
                <td>${noteParts.join('<br>') || '-'}</td>
                <td style="text-align:right;font-weight:700;color:${isCredit ? 'var(--green)' : 'var(--em)'}">${isCredit ? '+' : '-'}${fmtCur(entry.amount || 0)}</td>
                <td style="text-align:right">${fmtCur(entry.balance_after || 0)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : `<div style="padding:24px 4px;color:var(--t3);text-align:center">No entries match this filter.</div>`}
  `;
}

function refreshBankHistoryModalBody() {
  const body = document.getElementById('bankHistoryModalBody');
  if (body) body.innerHTML = renderBankHistoryModalBody();
}

function setBankHistoryFilter(filter) {
  _bankHistoryState.filter = String(filter || 'all');
  refreshBankHistoryModalBody();
}

function setBankHistoryDateRange(fromValue, toValue) {
  _bankHistoryState.from = String(fromValue || '').trim();
  _bankHistoryState.to = String(toValue || '').trim();
  refreshBankHistoryModalBody();
}

async function showBankHistoryModal(bankId) {
  const bank = _findBankAccountById(bankId);
  if (!bank) {
    toast('Bank account not found', 'warning');
    return;
  }
  _bankHistoryState = { bank, rows: [], filter: 'all', from: '', to: '' };
  openModal(`Bank History - ${escHtml(bank.bank_name)}${bank.account_name ? ` - ${escHtml(bank.account_name)}` : ''}`, `
    <div id="bankHistoryModalBody" style="min-height:180px;display:flex;align-items:center;justify-content:center;color:var(--t3)">
      Loading history...
    </div>
    <div class="fa">
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>`);
  const body = document.getElementById('bankHistoryModalBody');
  try {
    const result = await api(`/api/banks/${bankId}/history`);
    const rows = Array.isArray(result?.history) ? result.history : [];
    if (!body) return;
    _bankHistoryState.rows = rows;
    if (!rows.length) {
      body.innerHTML = `<div style="padding:16px 4px;color:var(--t3)">No bank history yet for this account.</div>`;
      return;
    }
    refreshBankHistoryModalBody();
  } catch (error) {
    if (body) body.innerHTML = `<div style="padding:16px 4px;color:var(--em)">Could not load bank history.</div>`;
  }
}

function renderBankHistoryModalBody() {
  const rows = _bankHistoryFilteredRows();
  const filter = _bankHistoryState.filter || 'all';
  const totals = rows.reduce((acc, entry) => {
    const amount = Number(entry?.amount || 0);
    const direction = String(entry?.direction || '').toLowerCase();
    const type = String(entry?.entry_type || '').toLowerCase();
    acc.count += 1;
    if (direction === 'credit') acc.credit += amount;
    else acc.debit += amount;
    if (type === 'opening_balance') acc.opening += amount;
    else if (type === 'fund_added') acc.added += amount;
    else if (type === 'fund_removed') acc.removed += amount;
    else if (type === 'transfer_in') acc.transferIn += amount;
    else if (type === 'transfer_out') acc.transferOut += amount;
    else acc.other += amount;
    return acc;
  }, { count: 0, credit: 0, debit: 0, opening: 0, added: 0, removed: 0, transferIn: 0, transferOut: 0, other: 0 });
  return `
    <div class="bank-history-shell">
      <div class="bank-history-toolbar">
        <div class="bank-history-filter-chips">
          ${[
            ['all', 'All'],
            ['credit', 'Credits'],
            ['debit', 'Debits'],
            ['transfer', 'Transfers'],
          ].map(([key, label]) => `
            <button class="chip ${filter === key ? 'active' : ''}" onclick="setBankHistoryFilter('${key}')">${label}</button>
          `).join('')}
        </div>
        <div class="bank-history-export-actions">
          <button class="btn btn-s btn-sm" onclick="downloadBankHistoryCsv()">CSV</button>
          <button class="btn btn-s btn-sm" onclick="downloadBankHistoryPdf()">PDF</button>
        </div>
      </div>
      <div class="bank-history-range-grid">
        <label class="fl" style="margin:0">From
          <input class="fi" type="date" id="bankHistoryFromDate" value="${escHtml(_bankHistoryState.from || '')}" onchange="setBankHistoryDateRange(this.value, document.getElementById('bankHistoryToDate')?.value || '')">
        </label>
        <label class="fl" style="margin:0">To
          <input class="fi" type="date" id="bankHistoryToDate" value="${escHtml(_bankHistoryState.to || '')}" onchange="setBankHistoryDateRange(document.getElementById('bankHistoryFromDate')?.value || '', this.value)">
        </label>
      </div>
      <div class="bank-history-summary-grid">
        <div class="bank-history-stat-card">
          <div class="bank-history-stat-label">Entries</div>
          <div class="bank-history-stat-value">${rows.length}</div>
        </div>
        <div class="bank-history-stat-card">
          <div class="bank-history-stat-label">Credits</div>
          <div class="bank-history-stat-value green">${fmtCur(totals.credit)}</div>
        </div>
        <div class="bank-history-stat-card">
          <div class="bank-history-stat-label">Debits</div>
          <div class="bank-history-stat-value red">${fmtCur(totals.debit)}</div>
        </div>
      </div>
      <div class="bank-history-breakdown-card">
        <div class="bank-history-breakdown-title">Breakdown</div>
        <div class="bank-history-breakdown-list">
          <span>Opening ${fmtCur(totals.opening)}</span>
          <span>Added ${fmtCur(totals.added)}</span>
          <span>Removed ${fmtCur(totals.removed)}</span>
          <span>Transfer In ${fmtCur(totals.transferIn)}</span>
          <span>Transfer Out ${fmtCur(totals.transferOut)}</span>
          ${totals.other ? `<span>Other ${fmtCur(totals.other)}</span>` : ''}
        </div>
      </div>
      ${rows.length ? `
        <div class="bank-history-table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Type</th>
                <th>Note</th>
                <th style="text-align:right">Amount</th>
                <th style="text-align:right">Balance After</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((entry) => {
                const isCredit = String(entry.direction || '').toLowerCase() === 'credit';
                const noteParts = [];
                if (entry.note) noteParts.push(escHtml(entry.note));
                if (entry.related_bank_name) {
                  noteParts.push(`Other bank: ${escHtml(entry.related_bank_name)}${entry.related_account_name ? ` - ${escHtml(entry.related_account_name)}` : ''}`);
                }
                return `<tr>
                  <td>${_bankHistoryTimeLabel(entry.transaction_date || entry.created_at)}</td>
                  <td style="text-transform:capitalize">${escHtml(_bankHistoryTypeLabel(entry))}</td>
                  <td>${noteParts.join('<br>') || '-'}</td>
                  <td style="text-align:right;font-weight:700;color:${isCredit ? 'var(--green)' : 'var(--em)'}">${isCredit ? '+' : '-'}${fmtCur(entry.amount || 0)}</td>
                  <td style="text-align:right">${fmtCur(entry.balance_after || 0)}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div class="bank-history-empty">No entries match this filter.</div>`}
    </div>
  `;
}

async function showBankHistoryModal(bankId) {
  const bank = _findBankAccountById(bankId);
  if (!bank) {
    toast('Bank account not found', 'warning');
    return;
  }
  _bankHistoryState = { bank, rows: [], filter: 'all', from: '', to: '' };
  window.__modalClassName = 'modal-wide bank-history-modal';
  bankPopup('history', `Bank History - ${escHtml(bank.bank_name)}${bank.account_name ? ` - ${escHtml(bank.account_name)}` : ''}`, `
    <div id="bankHistoryModalBody" style="min-height:180px;display:flex;align-items:center;justify-content:center;color:var(--t3)">
      Loading history...
    </div>
    <div class="fa">
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>`);
  const body = document.getElementById('bankHistoryModalBody');
  try {
    const result = await api(`/api/banks/${bankId}/history`);
    const rows = Array.isArray(result?.history) ? result.history : [];
    if (!body?.isConnected) return;
    _bankHistoryState.rows = rows;
    if (!rows.length) {
      body.innerHTML = `<div class="bank-history-empty">No bank history yet for this account.</div>`;
      return;
    }
    body.removeAttribute("style");
    refreshBankHistoryModalBody();
  } catch (error) {
    if (body) body.innerHTML = `<div class="bank-history-empty" style="color:var(--em)">Could not load bank history.</div>`;
  }
}

async function downloadBankHistoryPdf() {
  return downloadSharedWebReport('downloadBankHistoryPdf', [], { _bankHistoryState, bankRows: _bankHistoryFilteredRows() });
}

async function downloadBankHistoryPdf() {
  return downloadSharedWebReport('downloadBankHistoryPdf', [], { _bankHistoryState, bankRows: _bankHistoryFilteredRows() });
}

function downloadBankHistoryCsv() {
  const bank = _bankHistoryState.bank || null;
  const rows = _bankHistoryFilteredRows();
  if (!bank || !rows.length) {
    toast('No bank history rows to export', 'warning');
    return;
  }
  const csvEscape = (value) => {
    const text = String(value ?? '');
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [
    ['Date', 'Type', 'Note', 'Direction', 'Amount', 'Balance After'],
    ...rows.map((entry) => [
      _bankHistoryEntryDate(entry),
      _bankHistoryTypeLabel(entry),
      [entry.note || '', entry.related_bank_name ? `Other bank: ${entry.related_bank_name}${entry.related_account_name ? ` - ${entry.related_account_name}` : ''}` : ''].filter(Boolean).join(' | '),
      String(entry.direction || '').toLowerCase(),
      Number(entry.amount || 0).toFixed(2),
      Number(entry.balance_after || 0).toFixed(2),
    ]),
  ].map((row) => row.map(csvEscape).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(bank.bank_name || 'bank').replace(/[^a-z0-9]+/gi, '_')}_history.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function saveBankAccount(id) {
  const body = {
    bank_name: document.getElementById('baBank').value.trim(),
    account_name: document.getElementById('baName').value.trim(),
    account_type: document.getElementById('baType').value,
    balance: Number(document.getElementById('baBal').value),
    min_balance: Number(document.getElementById('baMin').value || 0),
  };
  if (!body.bank_name) { toast('Bank name is required', 'warning'); return; }
  if (body.bank_name.length > 80) { toast('Bank name must be 80 characters or fewer', 'warning'); return; }
  if (body.account_name && body.account_name.length > 80) { toast('Account name must be 80 characters or fewer', 'warning'); return; }
  if (!Number.isFinite(body.balance) || body.balance < 0) { toast('Current balance must be 0 or more', 'warning'); return; }
  if (!Number.isFinite(body.min_balance) || body.min_balance < 0) { toast('Minimum balance must be 0 or more', 'warning'); return; }
  const makeDefault = document.getElementById('bkDefault')?.checked && !_findBankAccountById(id)?.is_default;
  const r = id ? await api(`/api/banks/${id}`, { method: 'PUT', body }) : await api('/api/banks', { method: 'POST', body });
  if (r?.success || r?.id) {
    closeModal();
    if (makeDefault) await setDefaultBank(id || r.id, false);
    else toast(id ? 'Account updated' : 'Account added', 'success');
    await loadBankAccounts();
  }
  else toast(r?.error || 'Failed', 'error');
}

function showUpdateBalanceModal(id) {
  const a = _findBankAccountById(id);
  if (!a) return;
  bankPopup('money', 'Update Balance', `
    <div style="font-size:13px;color:var(--t2);margin-bottom:12px">${escHtml(a.bank_name)}${a.account_name ? ' â€” ' + escHtml(a.account_name) : ''}</div>
    <label class="fl">Current Balance (&#8377;)<input class="fi" type="number" step="0.01" id="baNewBal" value="${a.balance}" autofocus></label>
    <div class="fa" style="margin-top:14px">
      <button class="btn btn-p" onclick="doUpdateBalance(${id})">Update</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

async function doUpdateBalance(id) {
  const balance = parseFloat(document.getElementById('baNewBal').value);
  if (isNaN(balance) || balance < 0) { toast('Enter a valid balance (0 or more)', 'warning'); return; }
  const a = _findBankAccountById(id);
  const r = await api(`/api/banks/${id}`, { method: 'PUT', body: { ...a, balance } });
  if (r?.success) { closeModal(); toast('Balance updated', 'success'); loadBankAccounts(); }
  else toast(r?.error || 'Failed', 'error');
}

async function deleteBankAccount(id) {
  const account = _findBankAccountById(id);
  if (!account || !await confirmDialog('Delete ' + escHtml([account.bank_name,account.account_name].filter(Boolean).join(' · ')) + '?<br><small>This cannot be undone.</small>')) return;
  const r = await api(`/api/banks/${id}`, { method: 'DELETE' });
  if (r?.success) { toast('Deleted', 'success'); loadBankAccounts(); }
  else toast(r?.error || 'Failed', 'error');
}

async function setDefaultBank(id, reload = true) {
  const r = await api(`/api/banks/${id}/default`, { method: 'PUT' });
  if (r?.success) { toast('Default bank updated', 'success'); if (reload) loadBankAccounts(); }
  else toast(r?.error || 'Failed', 'error');
}

let bankAddAmountBusy = false;
function bankTopUpToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function bankPopup(kind, title, html, subtitle = '') {
  openModal(title, html);
  const modal = document.getElementById('modalContent');
  modal.classList.add('bk-pop');
  const heading = modal.querySelector('h3');
  heading.insertAdjacentHTML('beforebegin', '<span class="bk-logo">'+bankSymbol(kind)+'</span>');
  if (subtitle) heading.insertAdjacentHTML('beforeend','<small>'+escHtml(subtitle)+'</small>');
  const footer = modal.querySelector('.fa, .fd-modal-footer');
  if (footer) {
    footer.classList.add('fa');
    modal.append(footer);
  }
  const get = id => modal.querySelector('#'+id);
  function choices(input, values, label, select) {
    const wrap = document.createElement('div');
    wrap.className = 'bk-chips';
    input.closest('label').after(wrap);
    values.forEach(v=>{
      const btn = document.createElement('button');
      btn.type='button';
      btn.textContent=label(v);
      btn.onclick=()=>select(v);
      wrap.append(btn);
    });
    return wrap;
  }
  function fill(input, value) {
    input.value=value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const currency = n => fmtCur(n).replace(/\.00$/,'');
  if (get('baBank')) {
    const bank=get('baBank'), min=get('baMin'), bal=get('baBal');
    choices(bank,[...new Set([..._bankAccounts.map(a=>a.bank_name),'HDFC','SBI','ICICI','Axis'])].slice(0,6),v=>v,v=>fill(bank,v));
    choices(min,[0,1000,5000,10000],currency,v=>fill(min,v));
    const type=get('baType');
    const buttons=choices(type,Array.from(type.options),v=>v.text,v=>fill(type,v.value));
    type.hidden=true;
    buttons.className='bk-seg';
    type.closest('label').after(buttons);
    const sync=()=>Array.from(buttons.children).forEach((btn,i)=>btn.setAttribute('aria-pressed',i===type.selectedIndex));
    type.oninput=sync;
    sync();
    const grid=modal.querySelector('.fg');

    grid.insertAdjacentHTML('afterend',`<div class="bk-result"></div>
      <label class="bk-check"><input type="checkbox" id="bkDefault"> Default account · used first for expenses</label>`);

    const preview=()=>modal.querySelector('.bk-result').textContent='Spendable balance · '+fmtCur(Number(bal.value)-Number(min.value));
    min.oninput=bal.oninput=preview;
    preview();
  }
  if (get('bankTransferFrom')) {
    const amount=get('bankTransferAmount');
    const source=()=>_findBankAccountById(get('bankTransferFrom').value);
    choices(amount,['MAX'],v=>v,()=>{
      const a=source();
      if(a) fill(amount,Math.max(0,a.balance-a.min_balance).toFixed(2));
    });
    get('bankTransferHint').insertAdjacentHTML('afterend','<div class="bk-result"></div>');
    const preview=()=>{
      const a=source(), b=_findBankAccountById(get('bankTransferTo').value);
      if(a&&b) modal.querySelector('.bk-result').textContent=String(a.id)===String(b.id)?'Choose two different accounts':
        'After transfer · '+a.bank_name+' '+fmtCur(a.balance-Number(amount.value))+' → '+b.bank_name+' '+fmtCur(Number(b.balance)+Number(amount.value));
    };
    amount.closest('.modal-body').addEventListener('input',preview);
    requestAnimationFrame(()=>{if(amount.isConnected) preview();});
  }
  if (get('fdTenureYears')) {
    const years=get('fdTenureYears');
    const bar=choices(years,[6,12,24,36,60],n=>n<12?n+' months':n/12+' yr',n=>{
      get('fdTenureDays').value=0;
      get('fdTenureMonths').value=n%12;
      fill(years,Math.floor(n/12));
    });
    years.closest('.fd-modal-grid').prepend(bar);
  }
}

function showBankAddAmount(id) {
  const account = _findBankAccountById(id);
  if (!account) return;
  bankPopup('money','Add or remove money',`
    <div class="bk-seg" id="bkDirection"><button aria-pressed="true">+ Add</button><button aria-pressed="false">− Remove</button></div>
    <label class="fl">Amount<input id="bankAddAmount" class="fi" type="number" min="0.01" step="0.01" placeholder="0.00"></label>
    <div class="bk-chips" id="bkQuick"></div>
    <div class="fg"><label class="fl">Note<input id="bankAddNote" class="fi" placeholder="Optional note"></label>
    <label class="fl">Date<input id="bankAddDate" class="fi" type="date" value="${bankTopUpToday()}" required></label></div>
    <div class="bk-chips" id="bkNotes"></div>
    <div class="bk-result" aria-live="polite"></div>
    <div class="fa"><button type="button" class="btn btn-g" onclick="closeModal()">Cancel</button><button id="bankAddSave" type="button" class="btn btn-p" onclick="saveBankAddAmount(${Number(id)})">Add amount</button></div>`,[account.bank_name, account.account_name].filter(Boolean).join(' · '));
  const get=id=>document.getElementById(id);
  const amount=get('bankAddAmount');
  const buttons=Array.from(get('bkDirection').children);
  const preview=()=>document.querySelector('.bk-pop .bk-result').textContent='Now '+fmtCur(account.balance)+' → After '+fmtCur(Number(account.balance)+Number(amount.dataset.sign)*Number(amount.value));
  function direction(remove) {
    amount.dataset.sign=remove?'-1':'1';
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed', i===Number(remove)));
    get('bankAddSave').textContent=remove?'Remove amount':'Add amount';
    get('bankAddSave').classList.toggle('bk-remove',remove);
    get('bkQuick').innerHTML=[1000,5000,10000,25000].map(n=>`<button data-value="${n}">${remove?'−':'+'}${n.toLocaleString()}</button>`).join('');
    get('bkNotes').innerHTML=(remove?['ATM withdrawal','Bank charges','Cheque issued']:['Cash deposit','Salary','Interest credited','Refund']).map(n=>'<button>'+n+'</button>').join('');
    preview();
  }
  buttons.forEach((b,i)=>b.onclick=()=>direction(!!i));
  get('bkQuick').onclick=e=>{if(e.target.dataset.value){amount.value=Number(amount.value)+Number(e.target.dataset.value);preview();}};
  get('bkNotes').onclick=e=>{if(e.target.matches('button'))get('bankAddNote').value=e.target.textContent;};
  amount.oninput=preview;
  direction(false);
}
async function saveBankAddAmount(id) {
  if (bankAddAmountBusy) return;
  const amount = Number(document.getElementById('bankAddAmount')?.value);
  if (!Number.isFinite(amount) || amount <= 0) return toast('Enter a valid positive amount', 'warning');
  const delta = document.getElementById('bankAddAmount').dataset.sign === '-1' ? -amount : amount;
  if (delta < -Number(_findBankAccountById(id)?.balance)) return toast('Amount exceeds the balance', 'warning');
  const note = String(document.getElementById('bankAddNote')?.value || '').trim();
  const transactionDate = document.getElementById('bankAddDate')?.value;
  if (!transactionDate) return toast('Select a transaction date', 'warning');
  const button = document.getElementById('bankAddSave');
  bankAddAmountBusy = true;
  if (button) button.disabled = true;
  try {
    const result = await api('/api/bank-accounts/adjust-balance', { method: 'POST', body: { bank_account_id: Number(id), amount: delta, note, transaction_date: transactionDate } });
    if (!result?.success) throw new Error(result?.error || 'Could not change balance');
    closeModal();
    await loadBankAccounts();
    toast(delta < 0 ? 'Amount removed' : 'Amount added', 'success');
  } catch (error) { toast(error.message || 'Could not change balance', 'error'); }
  finally { bankAddAmountBusy = false; if (button) button.disabled = false; }
}

// Edit a bank balance in place on its card. Enter saves, Escape cancels.
function startBalanceEdit(id, currentBalance) {
  const wrap = document.getElementById(`bankBalWrap_${id}`);
  if (!wrap || wrap.querySelector('input')) return;
  const value = Number(currentBalance ?? _findBankAccountById(id)?.balance ?? 0) || 0;
  wrap.onclick = null;
  wrap.onkeydown = null;
  ['title', 'role', 'tabindex', 'aria-label'].forEach(name => wrap.removeAttribute(name));
  wrap.classList.add('bk-editing');
  wrap.innerHTML = `
    <input type="number" id="bankBalInput_${id}" class="bank-bal-input" value="${value}" step="0.01" min="0" inputmode="decimal" aria-label="New balance">
    <button type="button" class="bank-bal-btn bank-bal-save" title="Save" aria-label="Save balance">&#10003;</button>
    <button type="button" class="bank-bal-btn bank-bal-cancel" title="Cancel" aria-label="Cancel">&#10005;</button>`;
  const input = document.getElementById(`bankBalInput_${id}`);
  wrap.querySelector('.bank-bal-save').onclick = () => saveInlineBalance(id);
  wrap.querySelector('.bank-bal-cancel').onclick = () => cancelBalanceEdit(id);
  input.focus();
  input.select();
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveInlineBalance(id); }
    if (e.key === 'Escape') { e.preventDefault(); cancelBalanceEdit(id); }
  });
}

let bankInlineSaving = false;
async function saveInlineBalance(id) {
  const input = document.getElementById(`bankBalInput_${id}`);
  if (!input || bankInlineSaving) return;
  const val = Math.round(parseFloat(input.value) * 100) / 100;
  if (isNaN(val) || val < 0) { toast('Enter a balance of 0 or more', 'warning'); input.focus(); return; }
  if (val === Number(_findBankAccountById(id)?.balance)) return cancelBalanceEdit(id);
  bankInlineSaving = true;
  input.closest('.bk-value, .bank-card-balance-wrap')?.querySelectorAll('input,button').forEach(el => { el.disabled = true; });
  try {
    const r = await api(`/api/banks/${id}/balance`, { method: 'PATCH', body: { balance: val } });
    if (r?.success) { toast('Balance updated', 'success'); await loadBankAccounts(); }
    else { toast(r?.error || 'Failed', 'error'); cancelBalanceEdit(id); }
  } finally { bankInlineSaving = false; }
}

function cancelBalanceEdit() {
  loadBankAccounts();
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// MONTHLY PLANNER
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

function _localYM(d) { d = d || new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function _addMonths(ym, n) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+n,1); return _localYM(d); }
let _plannerMonth = _localYM();
const _todayMonth = _localYM();
let _previewBankBalances = {}; // in-memory overrides for preview mode {bankId: balance}
let _previewDataCache   = null; // cached preview response

function invalidatePlannerPreviewCache() {
  _previewDataCache = null;
  _previewBankBalances = {};
}

async function loadPlanner() {
  invalidatePlannerPreviewCache();
  document.getElementById('main').innerHTML = '<div class="tab-content"><div style="color:var(--t3);padding:40px;text-align:center">Loading...</div></div>';
  await renderPlanner();
}

function _bankDropdownOptions(selectedId) {
  const opts = `<option value="">-- None (Unassigned) --</option>` +
    _bankAccounts.map(a =>
      `<option value="${a.id}" ${selectedId == a.id ? 'selected' : ''}>${escHtml(a.bank_name)}${a.account_name ? ' - ' + escHtml(a.account_name) : ''}${a.is_default ? ' (Default)' : ''}</option>`
    ).join('');
  return opts;
}

function renderPlannerDefaults(defaults) {
  const active   = defaults.filter(d => d.is_active);
  const inactive = defaults.filter(d => !d.is_active);
  const total    = active.reduce((s, d) => s + d.amount, 0);

  const defRow = (d) => {
    const bankAcc = d.bank_account_id ? _bankAccounts.find(a => a.id == d.bank_account_id) : null;
    const bankLabel = d.auto_detect_bank
      ? `<span style="background:var(--bg2);color:var(--t2);font-size:10px;padding:1px 6px;border-radius:99px">Auto-debit</span>`
      : bankAcc
        ? `<span style="background:var(--bg2);color:var(--t2);font-size:10px;padding:1px 6px;border-radius:99px">${escHtml(bankAcc.bank_name)}</span>`
        : '';
    const interval = parseInt(d.interval_months) || 1;
    const intervalLabel = interval <= 1 ? 'each month' : `every ${interval} months${d.start_month ? ` from ${fmtMonYear(d.start_month + '-01')}` : ''}`;
    return `<div class="def-pay-row ${d.is_active ? '' : 'inactive'}">
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:600">${escHtml(d.name)} ${d.category ? `<span style="font-size:11px;color:var(--t3);font-weight:400">${escHtml(d.category)}</span>` : ''} ${bankLabel}</div>
        <div style="font-size:11px;color:var(--t3)">Due on day ${d.due_day} each month ${d.is_active ? '' : 'Â· <span style="color:var(--red)">Inactive</span>'}</div>
      </div>
      <div style="font-size:14px;font-weight:700;font-family:var(--mono);margin-right:8px">${fmtCur(d.amount)}</div>
      <button class="btn-d" style="color:var(--em)" onclick="showDefaultModal(${d.id})">Edit</button>
      <button class="btn-d" style="color:${d.is_active ? 'var(--amber)' : 'var(--green)'}" onclick="toggleDefault(${d.id},${d.is_active ? 0 : 1})">${d.is_active ? 'Disable' : 'Enable'}</button>
      <button class="btn-d" onclick="deleteDefault(${d.id})">Del</button>
    </div>`;
  };

  const rows = [...active, ...inactive].map(defRow).join('') ||
    `<div style="color:var(--t3);padding:24px;text-align:center;font-size:13px">No default payments yet. Add recurring bills, rent, subscriptions etc.</div>`;

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <div>
        <div style="font-size:16px;font-weight:700">Default Monthly Payments</div>
        <div style="font-size:12px;color:var(--t2);margin-top:2px">${active.length} active Â· Monthly total: <strong>${fmtCur(total)}</strong></div>
      </div>
      <button class="btn btn-p btn-sm" onclick="showDefaultModal()">+ Add Default</button>
    </div>
    <div class="table-wrap">${rows}</div>
    <div style="font-size:12px;color:var(--t3);margin-top:10px;padding:0 4px">These payments are automatically added to each month's planner on the specified due day.</div>`;
}

// â”€â”€ Default Payments Modal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function showDefaultModal(id) {
  let d = { name: '', amount: '', due_day: 1, category: '', is_active: 1, bank_account_id: null, auto_detect_bank: 0 };
  if (id) {
    const data = await api('/api/planner/defaults');
    const found = data?.defaults?.find(x => x.id === id);
    if (found) d = found;
  }
  const autoDetectChecked = d.auto_detect_bank ? 'checked' : '';
  openModal(id ? 'Edit Default Payment' : 'Add Default Payment', `
    <div class="fg">
      <label class="fl full">Name *<input class="fi" id="dpName" value="${escHtml(d.name)}" placeholder="e.g. Rent, Netflix, EMI..." autofocus></label>
      <label class="fl">Amount (&#8377;) *<input class="fi" type="number" step="0.01" id="dpAmt" value="${d.amount || ''}" placeholder="0.00"></label>
      <label class="fl">Due Day (1-28)<input class="fi" type="number" id="dpDay" value="${d.due_day || 1}" min="1" max="28">
        <span style="font-size:11px;color:var(--t3);margin-top:3px;display:block">Day of month when payment is due</span>
      </label>
      <label class="fl">Category<input class="fi" id="dpCat" value="${escHtml(d.category || '')}" placeholder="e.g. Rent, Utilities, Subscriptions"></label>
      <label class="fl">Bank Account<select class="fi" id="dpBank"><option value="">-- None --</option>${_bankDropdownOptions(d.bank_account_id)}</select></label>
      <label class="fl" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer">
        <input type="checkbox" id="dpAutoBank" ${autoDetectChecked}>
        <span>Auto-debit from this bank account</span>
      </label>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveDefault(${id || 'null'})">${id ? 'Update' : 'Add'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}


async function saveDefault(id) {
  const autoDetect = document.getElementById('dpAutoBank')?.checked ? 1 : 0;
  const bankVal = document.getElementById('dpBank')?.value;
  const body = {
    name: document.getElementById('dpName').value.trim(),
    amount: Number(document.getElementById('dpAmt').value),
    due_day: Number(document.getElementById('dpDay').value),
    category: document.getElementById('dpCat').value.trim() || null,
    is_active: 1,
    bank_account_id: bankVal ? parseInt(bankVal) : null,
    auto_detect_bank: autoDetect,
  };
  if (!body.name) { toast('Name is required', 'warning'); return; }
  if (body.name.length > 120) { toast('Name must be 120 characters or fewer', 'warning'); return; }
  if (!Number.isFinite(body.amount) || body.amount <= 0) { toast('Amount must be greater than 0', 'warning'); return; }
  if (!Number.isInteger(body.due_day) || body.due_day < 1 || body.due_day > 28) { toast('Due day must be between 1 and 28', 'warning'); return; }
  if (body.category && body.category.length > 80) { toast('Category must be 80 characters or fewer', 'warning'); return; }
  const r = id
    ? await api(`/api/planner/defaults/${id}`, { method: 'PUT', body })
    : await api('/api/planner/defaults', { method: 'POST', body });
  if (r?.success || r?.id) { closeModal(); toast(id ? 'Updated' : 'Added', 'success'); renderPlanner(); }
  else toast(r?.error || 'Failed', 'error');
}

async function toggleDefault(id, active) {
  const data = await api('/api/planner/defaults');
  const d = data?.defaults?.find(x => x.id === id);
  if (!d) return;
  await api(`/api/planner/defaults/${id}`, { method: 'PUT', body: { ...d, is_active: active } });
  renderPlanner();
}

async function deleteDefault(id) {
  if (!await confirmDialog('Delete this default payment? It won\'t be added to future months automatically.')) return;
  const r = await api(`/api/planner/defaults/${id}`, { method: 'DELETE' });
  if (r?.success) { toast('Deleted', 'success'); renderPlanner(); }
  else toast(r?.error || 'Failed', 'error');
}

// AI Lookup lives in public/js/ai-lookup-ui.js (loadAiLookup).

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// DAILY TRACKER
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
let _trackers = [];
let _selectedTrackerId = null;
let _trackerYear = new Date().getFullYear();
let _trackerViewMode = 'daily';
let _expenseBuckets = [];
let _selectedExpenseBucketId = null;
let _expenseBucketImportState = { preview: [], count: 0, skipped: 0, fileName: '', file: null };
let _fixedDeposits = [];
let _fixedDepositPeople = [];
let _fixedDepositTotals = { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 };
let _fixedDepositPersonFilter = 'all';
let _fixedDepositStatusFilter = 'all';
let _fixedDepositExpiryMonthFilter = '';
let _fixedDepositNumberSearch = '';
let _fixedDepositPage = 1;
let _selectedBankFixedDepositId = null;
let _showBankFixedDepositsPanel = false;
let _fixedDepositImportState = { preview: [], count: 0, skipped: 0, fileName: '', file: null };
let _trackerMonth = new Date().getMonth() + 1;
const _MONTHS_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];
function fmtMonYear(dateStr) {
  if (!dateStr) return '';
  const dt = new Date(String(dateStr).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(dt.getTime())) return String(dateStr).slice(0, 7);
  return `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
}

function showAddFriend() {
  openModal('Add Friend', `
    <label class="fl">Friend's Name<input class="fi" id="fName" placeholder="Enter name" maxlength="80" autofocus></label>
    <div class="fa" style="margin-top:16px"><button class="btn btn-p" onclick="addFriend()">Add</button><button class="btn btn-g" onclick="closeModal()">Cancel</button></div>`);
  bindModalSubmit(addFriend);
}

function showEditFriend(id, currentName) {
  openModal('Edit Friend', `
    <label class="fl">Friend's Name
      <input class="fi" id="fEditName" value="${escHtml(currentName || '')}" maxlength="80" autofocus>
    </label>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="renameFriend(${id})">Save</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => renameFriend(id));
}

async function loadFriendsOld() {
  const data = await api('/api/friends');
  if (!data) return;
  let list = data.friends || [];
  const nb = data.netBalance;

  if (friendSort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else if (friendSort === 'high') list.sort((a, b) => b.balance - a.balance);
  else list.sort((a, b) => a.balance - b.balance);

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div class="summary-card" style="text-align:center">
        <div class="summary-label">NET BALANCE</div>
        <div class="summary-amount" style="color:${balColorLight(nb)}">${fmtCur(nb)}</div>
        <div class="summary-words">${nb < 0 ? 'Overall you owe' : 'Overall you are owed'}</div>
      </div>
      <div class="filter-row">
        <button class="btn btn-p btn-sm" onclick="showAddFriend()">+ Add Friend</button>
        <button class="btn btn-s btn-sm" onclick="showFriendExcelImport()">Import Excel</button>
        <button class="btn btn-s btn-sm" onclick="showFriendsShareModal()" title="Share your friends list">Share</button>
        <button class="btn btn-s btn-sm" onclick="downloadFriendsPdf()">PDF</button>
        <div class="chip-group">
          ${['name', 'high', 'low'].map((s) => `<button class="chip ${friendSort === s ? 'active' : ''}" onclick="friendSort='${s}';loadFriends()">${s === 'name' ? 'A-Z' : s === 'high' ? 'Highest' : 'Lowest'}</button>`).join('')}
        </div>
      </div>
      <div>${list.length === 0 ? '<div class="empty-td">No friends yet. Add one to start tracking loans.</div>' : ''}
        ${list.map((f) => {
          const safeName = String(f.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
          const safeDeleteName = safeName || 'this friend';
          return `<div class="friend-card">
          <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer" onclick="selectedFriend=${f.id};loadFriendDetail()">
            <div class="avatar">${escHtml((f.name || '?')[0].toUpperCase())}</div>
            <div class="friend-info"><div class="friend-name">${escHtml(f.name)}</div><div style="font-size:11px;color:${balColor(f.balance)}">${f.balance < 0 ? 'You owe' : f.balance > 0 ? 'They owe' : 'Settled'}</div></div>
            <div class="friend-bal" style="color:${balColor(f.balance)}">${fmtCur(f.balance)}</div>
          </div>
          <button class="btn-d" style="color:var(--em)" onclick="stopEvent(event);showEditFriend(${f.id}, '${safeName}')">Edit</button>
          <button class="btn-d" style="color:var(--red)" onclick="stopEvent(event);deleteFriend(${f.id}, '${safeDeleteName}')">Del</button>
        </div>`;
        }).join('')}
      </div>
    </div>`;
}

function renderBankAccounts() {
  return renderBankAccountsPageView();
  const accounts = _bankAccounts;
  const totalBal = accounts.reduce((s, a) => s + a.balance, 0);
  const totalMin = accounts.reduce((s, a) => s + a.min_balance, 0);
  const spendable = totalBal - totalMin;

  const statBar = `
    <div class="bank-summary-bar">
      <div class="bank-stat"><div class="lbl">Total Balance</div><div class="val">${fmtCur(totalBal)}</div></div>
      <div class="bank-stat"><div class="lbl">Locked (Min Balance)</div><div class="val red">${fmtCur(totalMin)}</div></div>
      <div class="bank-stat"><div class="lbl">Spendable</div><div class="val green">${fmtCur(spendable)}</div></div>
      <div class="bank-stat"><div class="lbl">Accounts</div><div class="val">${accounts.length}</div></div>
    </div>`;

  const grid = accounts.length
    ? accounts.map((a) => {
        const spnd = a.balance - a.min_balance;
        const typeLabel = { savings: 'Savings', current: 'Current', salary: 'Salary' }[a.account_type] || a.account_type;
        return `<div class="bank-card${a.is_default ? ' bank-card-default' : ''}" id="bankCard_${a.id}" onclick="showBankModal(${a.id})" style="cursor:pointer">
          <div style="display:flex;justify-content:space-between;align-items:flex-start">
            <div>
              <div class="bank-card-name">${escHtml(a.bank_name)}${a.account_name ? ' â€” ' + escHtml(a.account_name) : ''}
                ${a.is_default ? '<span class="bank-default-badge">Default</span>' : ''}
              </div>
              <div class="bank-card-type">${typeLabel}</div>
            </div>
          </div>
          <div class="bank-card-balance-wrap" id="bankBalWrap_${a.id}" onclick="stopEvent(event);startBalanceEdit(${a.id}, ${a.balance})" title="Click to edit balance">
            <div class="bank-card-balance bank-bal-display" id="bankBalDisplay_${a.id}">${fmtCur(a.balance)}</div>
            <span class="bank-bal-edit-hint">Edit</span>
          </div>
          <div class="bank-card-spendable" id="bankSpend_${a.id}">Spendable: ${fmtCur(Math.max(0, spnd))}</div>
          <div class="bank-card-minbal">Min. balance locked: ${fmtCur(a.min_balance)}</div>
          <div class="bank-card-actions" onclick="stopEvent(event)">
            <button class="btn btn-p btn-sm" onclick="showBankAddAmount(${a.id})">+ Add amount</button>
            <button class="btn btn-s btn-sm" onclick="showBankModal(${a.id})">Edit</button>
            <button class="btn btn-s btn-sm" onclick="showBankHistoryModal(${a.id})">History</button>
            ${!a.is_default ? `<button class="btn btn-sm" style="border:1px solid var(--acc);background:transparent;color:var(--acc)" onclick="setDefaultBank(${a.id})">Set Default</button>` : ''}
            <button class="btn-d" onclick="deleteBankAccount(${a.id})">Delete</button>
          </div>
        </div>`;
      }).join('')
    : `<div style="color:var(--t3);text-align:center;padding:40px;background:var(--white);border-radius:16px;border:2px dashed var(--border);grid-column:1/-1">
        <div style="font-size:32px;margin-bottom:12px">Bank</div>
        <div style="font-weight:600;margin-bottom:6px">No bank accounts added yet</div>
        <div style="font-size:13px">Click "Add Account" to track your balances</div>
      </div>`;

  const fdRows = fixedDepositFilteredRows();
  const fdPageState = fixedDepositPageState(fdRows);
  const fdTotals = fdRows.reduce((acc, item) => {
    acc.amount_deposited += Number(item.amount_deposited || 0);
    acc.maturity_amount += Number(item.maturity_amount || 0);
    acc.interest_amount += Number(item.interest_amount || 0);
    acc.count += 1;
    if (String(item.status || '').toLowerCase() === 'expired') acc.expired += 1;
    else acc.ongoing += 1;
    return acc;
  }, { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 });
  const fdPeopleOptions = ['all', ...(_fixedDepositPeople || [])]
    .map((person) => `<option value="${escHtml(person)}" ${String(person) === String(_fixedDepositPersonFilter) ? 'selected' : ''}>${escHtml(person === 'all' ? 'All people' : person)}</option>`)
    .join('');
  const selectedFd = fdRows.find((item) => String(item.id) === String(_selectedBankFixedDepositId || '')) || null;
  const fdCards = fdRows.length ? fdRows.map((item) => {
    const expired = String(item.status || '').toLowerCase() === 'expired';
    const selected = String(item.id) === String(_selectedBankFixedDepositId || '');
    return `
      <div class="bank-card${selected ? ' bank-card-default' : ''}" style="${expired ? 'background:#fff8f8;border-color:#f0c9c9;' : ''};cursor:pointer" onclick="selectBankFixedDeposit(${item.id})">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
          <div style="min-width:0;flex:1">
            <div class="bank-card-name">${escHtml(item.person_name || 'Fixed Deposit')}</div>
            <div class="bank-card-type">${escHtml(item.bank_name || '-')} · ${escHtml(item.fd_number || '-')}</div>
          </div>
          ${fixedDepositStatusChip(item.status)}
        </div>
        <div class="bank-card-balance" style="font-size:18px;margin-top:16px">${fmtCur(item.maturity_amount || 0)}</div>
        <div class="bank-card-spendable" style="margin-top:8px">Deposited: ${fmtCur(item.amount_deposited || 0)}</div>
        <div class="bank-card-minbal">Interest: ${fmtCur(item.interest_amount || 0)}</div>
        <div class="bank-card-minbal">${escHtml(item.deposit_date || '-')} to ${escHtml(item.maturity_date || '-')}</div>
        <div class="bank-card-actions" style="gap:6px" onclick="stopEvent(event)">
          <button class="btn-d" style="color:var(--green);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="renewFixedDeposit(${item.id})" title="Renew FD" aria-label="Renew FD">${fixedDepositActionIcon('renew')}</button>
          <button class="btn-d" style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="showFixedDepositModal(${item.id})" title="Edit FD" aria-label="Edit FD">${fixedDepositActionIcon('edit')}</button>
          <button class="btn-d" style="color:var(--em);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="deleteFixedDeposit(${item.id})" title="Delete FD" aria-label="Delete FD">${fixedDepositActionIcon('delete')}</button>
        </div>
      </div>`;
  }).join('') : `<div style="color:var(--t3);text-align:center;padding:40px;background:var(--white);border-radius:16px;border:2px dashed var(--border);grid-column:1/-1">No fixed deposits match these filters yet.</div>`;
  const selectedFdTable = selectedFd ? `
    <div class="card" style="padding:14px;margin-top:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px">
        <div>
          <div style="font-size:16px;font-weight:700;color:var(--t1)">${escHtml(selectedFd.person_name || 'Fixed Deposit')}</div>
          <div style="font-size:12px;color:var(--t3);margin-top:4px">${escHtml(selectedFd.bank_name || '-')} · ${escHtml(selectedFd.fd_number || '-')}</div>
        </div>
        <button class="btn btn-s btn-sm" onclick="selectBankFixedDeposit('')">Close</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th style="width:94px">Action</th>
            <th style="width:102px">Status</th>
            <th>Person</th>
            <th>Bank</th>
            <th>FD No.</th>
            <th style="text-align:right">Rate</th>
            <th>Deposit</th>
            <th>Maturity</th>
            <th style="text-align:right">Deposited</th>
            <th style="text-align:right">Matured</th>
            <th style="text-align:right">Interest</th>
            <th>Reminder</th>
          </tr></thead>
          <tbody>
            <tr>
              <td style="padding:6px 8px;width:94px">
                <div style="display:flex;gap:2px;justify-content:flex-start;white-space:nowrap">
                  <button class="btn-d" style="color:var(--green);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="renewFixedDeposit(${selectedFd.id})" title="Renew FD" aria-label="Renew FD">${fixedDepositActionIcon('renew')}</button>
                  <button class="btn-d" style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="showFixedDepositModal(${selectedFd.id})" title="Edit FD" aria-label="Edit FD">${fixedDepositActionIcon('edit')}</button>
                  <button class="btn-d" style="color:var(--em);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="deleteFixedDeposit(${selectedFd.id})" title="Delete FD" aria-label="Delete FD">${fixedDepositActionIcon('delete')}</button>
                </div>
              </td>
              <td style="padding:6px 8px;width:102px">${fixedDepositStatusChip(selectedFd.status)}</td>
              <td style="padding:8px 10px">${escHtml(selectedFd.person_name || '-')}</td>
              <td style="padding:8px 10px">${escHtml(selectedFd.bank_name || '-')}</td>
              <td style="padding:8px 10px;font-family:var(--mono)">${escHtml(selectedFd.fd_number || '-')}</td>
              <td style="padding:8px 10px;text-align:right">${Number(selectedFd.interest_rate || 0).toFixed(2)}%</td>
              <td style="padding:8px 10px">${escHtml(selectedFd.deposit_date || '-')}</td>
              <td style="padding:8px 10px">${escHtml(selectedFd.maturity_date || '-')}</td>
              <td style="padding:8px 10px;text-align:right;font-weight:600">${fmtCur(selectedFd.amount_deposited || 0)}</td>
              <td style="padding:8px 10px;text-align:right;font-weight:600">${fmtCur(selectedFd.maturity_amount || 0)}</td>
              <td style="padding:8px 10px;text-align:right">${fmtCur(selectedFd.interest_amount || 0)}</td>
              <td style="padding:8px 10px;font-size:12px">${selectedFd.notify_enabled || selectedFd.email_enabled ? `${Number(selectedFd.reminder_days_before || 0)}d before · ${escHtml(String(selectedFd.reminder_frequency || 'once'))}` : 'Off'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>` : `
      <div class="card" style="padding:18px;margin-top:16px;text-align:center;color:var(--t3)">
        Select an FD tile to view its detail table.
      </div>`;
  const fdLegacySection = `
    <div class="summary-card" style="margin:24px 0 18px">
      <div class="summary-top">
        <div>
          <div class="summary-label">FIXED DEPOSITS</div>
          <div class="summary-amount">${fmtCur(fdTotals.maturity_amount || 0)}</div>
          <div class="summary-words">${fdTotals.count} FDs · Deposited ${fmtCur(fdTotals.amount_deposited || 0)} · Interest ${fmtCur(fdTotals.interest_amount || 0)}</div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="count-box"><div class="num">${fdTotals.ongoing}</div><div class="lbl">ongoing</div></div>
          <div class="count-box" style="background:#fff1f1;border:1px solid #f0b8b8;box-shadow:none">
            <div class="num" style="color:#c72626">${fdTotals.expired}</div>
            <div class="lbl" style="color:#a61b1b;opacity:1">expired</div>
          </div>
        </div>
      </div>
    </div>
    <div class="card" style="padding:14px;margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px">
        <div style="font-size:16px;font-weight:700;color:var(--t1)">Fixed Deposits</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-s btn-sm" onclick="downloadFixedDepositsPdf()">PDF</button>
          <button class="btn btn-s btn-sm" onclick="showFixedDepositImportModal()">Import Excel</button>
          <button class="btn btn-p btn-sm" onclick="showFixedDepositModal()">+ Add FD</button>
        </div>
      </div>
      ${fixedDepositFilterControlsHtml(fdPeopleOptions)}
    </div>
    <div class="bank-grid">${fdCards}</div>
    ${selectedFdTable}`;

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      <div class="summary-card" style="margin-bottom:20px">
        <div class="summary-top">
          <div>
            <div class="summary-label">TOTAL SPENDABLE BALANCE</div>
            <div class="summary-amount">${fmtCur(spendable)}</div>
            <div class="summary-words">${amountWords(spendable)}</div>
          </div>
          <div class="count-box"><div class="num">${accounts.length}</div><div class="lbl">accounts</div></div>
        </div>
      </div>
      ${statBar}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:10px;flex-wrap:wrap">
        <div style="font-size:16px;font-weight:700">My Bank Accounts</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-s btn-sm" onclick="showBankTransferModal()">Transfer</button>
          <button class="btn btn-p btn-sm" onclick="showBankModal()">+ Add Account</button>
        </div>
      </div>
      <div class="bank-grid">${grid}</div>
    </div>`;
}

function showBankModal(id) {
  const found = id ? _findBankAccountById(id) : null;
  const a = found || { bank_name: '', account_name: '', account_type: 'savings', balance: '', min_balance: '' };
  bankPopup('account', id ? 'Edit Bank Account' : 'Add Bank Account', `
    <div class="fg">
      <label class="fl">Bank Name *<input class="fi" id="baBank" value="${escHtml(a.bank_name)}" placeholder="e.g. HDFC, SBI, ICICI" maxlength="80"></label>
      <label class="fl">Account Name<input class="fi" id="baName" value="${escHtml(a.account_name || '')}" placeholder="e.g. Primary Savings" maxlength="80"></label>
      <label class="fl">Account Type<select class="fi" id="baType">
        <option value="savings" ${a.account_type === 'savings' ? 'selected' : ''}>Savings</option>
        <option value="current" ${a.account_type === 'current' ? 'selected' : ''}>Current</option>
        <option value="salary" ${a.account_type === 'salary' ? 'selected' : ''}>Salary</option>
      </select></label>
      <label class="fl">Current Balance (Rs) *<input class="fi" type="number" step="0.01" id="baBal" value="${a.balance || ''}" placeholder="0.00"></label>
      <label class="fl">Minimum Balance (Rs)<input class="fi" type="number" step="0.01" id="baMin" value="${a.min_balance || ''}" placeholder="0.00">
        <span style="font-size:11px;color:var(--t3);margin-top:3px;display:block">Amount you cannot spend (locked by bank)</span>
      </label>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveBankAccount(${id || 'null'})">${id ? 'Update' : 'Add Account'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  const toggle=document.getElementById('bkDefault');
  toggle.disabled=toggle.checked=!!a.is_default;
  bindModalSubmit(() => saveBankAccount(id || null));
}

async function showDefaultModal(id) {
  let d = { name: '', amount: '', due_day: 1, category: '', is_active: 1, bank_account_id: null, auto_detect_bank: 0 };
  if (id) {
    const data = await api('/api/planner/defaults');
    const found = data?.defaults?.find((x) => x.id === id);
    if (found) d = found;
  }
  const autoDetectChecked = d.auto_detect_bank ? 'checked' : '';
  openModal(id ? 'Edit Default Payment' : 'Add Default Payment', `
    <div class="fg">
      <label class="fl full">Name *<input class="fi" id="dpName" value="${escHtml(d.name)}" placeholder="e.g. Rent, Netflix, EMI..." maxlength="120" autofocus></label>
      <label class="fl">Amount (Rs) *<input class="fi" type="number" step="0.01" id="dpAmt" value="${d.amount || ''}" placeholder="0.00"></label>
      <label class="fl">Due Day (1-28)<input class="fi" type="number" id="dpDay" value="${d.due_day || 1}" min="1" max="28"></label>
      <label class="fl">Category<input class="fi" id="dpCat" value="${escHtml(d.category || '')}" placeholder="e.g. Rent, Utilities, Subscriptions" maxlength="80"></label>
      <label class="fl">Bank Account<select class="fi" id="dpBank"><option value="">-- None --</option>${_bankDropdownOptions(d.bank_account_id)}</select></label>
      <label class="fl" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer">
        <input type="checkbox" id="dpAutoBank" ${autoDetectChecked}>
        <span>Auto-debit from this bank account</span>
      </label>
    </div>
    <div class="fa">
      <button class="btn btn-p" onclick="saveDefault(${id || 'null'})">${id ? 'Update' : 'Add'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveDefault(id || null));
}

function renderTrackerToolbar(extraActions = '') {
  return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap">
        <div>
          <div style="font-size:16px;font-weight:700;color:var(--t1)">Tracker Workspace</div>
          <div style="font-size:12px;color:var(--t3)">Daily trackers for quantity tracking, or expense buckets for SIPs, fees, subscriptions, and other focused spending.</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn ${_trackerViewMode === 'daily' ? 'btn-p' : 'btn-s'} btn-sm" onclick="_trackerViewMode='daily';_selectedExpenseBucketId=null;renderTrackerGrid()">Daily Trackers</button>
          <button class="btn ${_trackerViewMode === 'bucket' ? 'btn-p' : 'btn-s'} btn-sm" onclick="_trackerViewMode='bucket';_selectedTrackerId=null;renderTrackerGrid()">Expense Buckets</button>
          ${extraActions}
        </div>
      </div>`;
}

function fixedDepositFilteredRows() {
  return (_fixedDeposits || []).filter((item) => {
    if (_fixedDepositPersonFilter !== 'all' && String(item.person_name || '') !== String(_fixedDepositPersonFilter || '')) return false;
    if (_fixedDepositStatusFilter !== 'all' && String(item.status || '') !== String(_fixedDepositStatusFilter || '')) return false;
    if (_fixedDepositExpiryMonthFilter) {
      const maturityMonthKey = String(item?.maturity_date || '').slice(0, 7);
      if (maturityMonthKey !== _fixedDepositExpiryMonthFilter) return false;
    }
    if (_fixedDepositNumberSearch) {
      const haystack = String(item?.fd_number || '').trim().toLowerCase();
      if (!haystack.includes(String(_fixedDepositNumberSearch || '').trim().toLowerCase())) return false;
    }
    return true;
  }).sort((a, b) => {
    const aDate = String(a?.maturity_date || '');
    const bDate = String(b?.maturity_date || '');
    if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
    if (aDate && !bDate) return -1;
    if (!aDate && bDate) return 1;
    return String(a?.fd_number || '').localeCompare(String(b?.fd_number || ''));
  });
}

function fixedDepositPageState(rows = []) {
  const pageSize = 10;
  const totalRows = Array.isArray(rows) ? rows.length : 0;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const currentPage = Math.min(Math.max(1, parseInt(_fixedDepositPage, 10) || 1), totalPages);
  _fixedDepositPage = currentPage;
  const startIndex = totalRows ? (currentPage - 1) * pageSize : 0;
  const endIndex = totalRows ? Math.min(startIndex + pageSize, totalRows) : 0;
  return {
    pageSize,
    totalRows,
    totalPages,
    currentPage,
    startIndex,
    endIndex,
    pageRows: rows.slice(startIndex, endIndex),
  };
}

function fixedDepositPaginationHtml(pageState) {
  if (!pageState || pageState.totalRows <= pageState.pageSize) return '';
  const pages = typeof paginationPages === 'function'
    ? paginationPages(pageState.currentPage, pageState.totalPages)
    : Array.from({ length: pageState.totalPages }, (_, index) => index + 1);
  return `
    <div class="pagination" style="margin-top:14px">
      <button class="pg-btn" ${pageState.currentPage <= 1 ? 'disabled' : ''} onclick="setFixedDepositPage(${pageState.currentPage - 1})">&larr; Prev</button>
      <div class="pg-info">
        <span class="pg-range">${pageState.startIndex + 1}&ndash;${pageState.endIndex} of ${pageState.totalRows}</span>
        <div class="pg-pages">
            ${pages.map((page) => page === '...'
              ? '<span class="pg-ellipsis">...</span>'
              : `<button class="pg-num ${page === pageState.currentPage ? 'active' : ''}" onclick="setFixedDepositPage(${page})">${page}</button>`).join('')}
        </div>
      </div>
      <button class="pg-btn" ${pageState.currentPage >= pageState.totalPages ? 'disabled' : ''} onclick="setFixedDepositPage(${pageState.currentPage + 1})">Next &rarr;</button>
    </div>`;
}

function fixedDepositDurationParts(source = {}) {
  const totalMonths = Number(source?.tenure_months || 0);
  const years = Number(source?.tenure_years ?? Math.floor(totalMonths / 12)) || 0;
  const extraMonths = Number(source?.tenure_extra_months ?? (totalMonths % 12)) || 0;
  const days = Number(source?.tenure_days || 0) || 0;
  return {
    years: Math.max(0, years),
    months: Math.max(0, extraMonths),
    days: Math.max(0, days),
  };
}

function fixedDepositTotalMonthsFromParts(parts = {}) {
  const years = Number(parts.years || 0);
  const months = Number(parts.months || 0);
  return Math.max(0, (years * 12) + months);
}

function fixedDepositDurationMonthsForInterest(parts = {}) {
  return fixedDepositTotalMonthsFromParts(parts) + (Math.max(0, Number(parts.days || 0)) / 30);
}

function fixedDepositAddDuration(dateValue, parts = {}) {
  const raw = String(dateValue || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  const [year, month, day] = raw.split('-').map(Number);
  const next = new Date(year, month - 1, day);
  if (Number.isNaN(next.getTime())) return '';
  const originalDay = next.getDate();
  const totalMonths = fixedDepositTotalMonthsFromParts(parts);
  if (totalMonths > 0) {
    next.setMonth(next.getMonth() + totalMonths);
    if (next.getDate() !== originalDay) next.setDate(0);
  }
  const extraDays = Math.max(0, Number(parts.days || 0));
  if (extraDays > 0) next.setDate(next.getDate() + extraDays);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

function fixedDepositDurationDiffParts(startDate, endDate) {
  const start = String(startDate || '').trim();
  const end = String(endDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return { years: 0, months: 0, days: 0, totalMonths: '' };
  }
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  let from = new Date(sy, sm - 1, sd);
  const to = new Date(ey, em - 1, ed);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) {
    return { years: 0, months: 0, days: 0, totalMonths: '' };
  }
  let years = 0;
  let months = 0;
  while (true) {
    const nextYear = new Date(from);
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    if (nextYear <= to) {
      years += 1;
      from = nextYear;
      continue;
    }
    break;
  }
  while (true) {
    const nextMonth = new Date(from);
    const originalDay = nextMonth.getDate();
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    if (nextMonth.getDate() !== originalDay) nextMonth.setDate(0);
    if (nextMonth <= to) {
      months += 1;
      from = nextMonth;
      continue;
    }
    break;
  }
  const days = Math.max(0, Math.round((to - from) / 86400000));
  return {
    years,
    months,
    days,
    totalMonths: String((years * 12) + months || ''),
  };
}

function fixedDepositFilterSummary() {
  const parts = [];
  parts.push(_fixedDepositPersonFilter !== 'all' ? _fixedDepositPersonFilter : 'All people');
  parts.push(_fixedDepositStatusFilter !== 'all' ? _fixedDepositStatusFilter : 'All statuses');
  if (_fixedDepositExpiryMonthFilter) {
    const [year, month] = String(_fixedDepositExpiryMonthFilter).split('-').map(Number);
    if (year && month) parts.push(`Expiry ${_MONTHS_LONG[month - 1]} ${year}`);
  }
  if (_fixedDepositNumberSearch) parts.push(`FD ${_fixedDepositNumberSearch}`);
  return parts.join(' · ');
}

function fixedDepositFilterControlsHtml(peopleOptions) {
  return `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
      <label class="fl" style="min-width:220px">Person
        <select class="fi" onchange="setFixedDepositPersonFilter(this.value)">${peopleOptions}</select>
      </label>
      <label class="fl" style="min-width:170px">Expiry Month
        <input class="fi" type="month" value="${escHtml(_fixedDepositExpiryMonthFilter || '')}" onchange="setFixedDepositExpiryMonthFilter(this.value)">
      </label>
      <label class="fl" style="min-width:220px;flex:1 1 220px">FD Number
        <input class="fi" value="${escHtml(_fixedDepositNumberSearch || '')}" placeholder="Search FD number" oninput="setFixedDepositNumberSearch(this.value)">
      </label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;padding-bottom:2px">
        <button class="btn ${_fixedDepositStatusFilter === 'all' ? 'btn-p' : 'btn-s'} btn-sm" onclick="setFixedDepositStatusFilter('all')">All</button>
        <button class="btn ${_fixedDepositStatusFilter === 'ongoing' ? 'btn-p' : 'btn-s'} btn-sm" onclick="setFixedDepositStatusFilter('ongoing')">Ongoing</button>
        <button class="btn ${_fixedDepositStatusFilter === 'expired' ? 'btn-p' : 'btn-s'} btn-sm" onclick="setFixedDepositStatusFilter('expired')">Expired</button>
        ${_fixedDepositExpiryMonthFilter || _fixedDepositNumberSearch ? `<button class="btn btn-s btn-sm" onclick="setFixedDepositExpiryMonthFilter('');setFixedDepositNumberSearch('')">Clear</button>` : ''}
      </div>
    </div>`;
}

function fixedDepositStatusChip(status) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'expired') {
    return `<span class="badge" style="background:#fff0f0;color:#ba2d2d;border:1px solid #f0c9c9">Expired</span>`;
  }
  return `<span class="badge" style="background:#ebf8f0;color:#1f7a46;border:1px solid #c9e7d4">Ongoing</span>`;
}

function fixedDepositActionIcon(kind) {
  const icons = {
    renew: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    edit: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.2-1 9.5-9.5a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m13.5 7.5 3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    delete: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M8 7l1-2h6l1 2M8 7l.6 11a2 2 0 0 0 2 1.9h2.8a2 2 0 0 0 2-1.9L16 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  return icons[kind] || '';
}

function fixedDepositAddMonths(dateValue, months) {
  const raw = String(dateValue || '').trim();
  const totalMonths = Number(months || 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !(totalMonths > 0)) return '';
  const [year, month, day] = raw.split('-').map(Number);
  const base = new Date(year, month - 1, day);
  if (Number.isNaN(base.getTime())) return '';
  const next = new Date(base);
  next.setMonth(next.getMonth() + totalMonths);
  if (next.getDate() !== day) next.setDate(0);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

function fixedDepositMonthDiff(startDate, endDate) {
  const start = String(startDate || '').trim();
  const end = String(endDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return '';
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  let months = ((ey - sy) * 12) + (em - sm);
  if (ed < sd) months -= 1;
  return months > 0 ? String(months) : '';
}

function fixedDepositAddDays(dateValue, days) {
  const raw = String(dateValue || '').trim();
  const totalDays = Number(days || 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  const [year, month, day] = raw.split('-').map(Number);
  const base = new Date(year, month - 1, day);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + totalDays);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
}

function fixedDepositCompoundedValues() {
  const principal = Number(document.getElementById('fdAmountDeposited')?.value || 0);
  const rate = Number(document.getElementById('fdInterestRate')?.value || 0);
  const tenureMonths = fixedDepositDurationMonthsForInterest({
    years: document.getElementById('fdTenureYears')?.value || 0,
    months: document.getElementById('fdTenureMonths')?.value || 0,
    days: document.getElementById('fdTenureDays')?.value || 0,
  });
  if (!(principal > 0) || !(rate >= 0) || !(tenureMonths > 0)) {
    return { interest: 0, maturity: principal > 0 ? principal : 0 };
  }
  const years = tenureMonths / 12;
  const maturity = principal * Math.pow(1 + (rate / 400), 4 * years);
  const roundedMaturity = Math.round(maturity * 100) / 100;
  const roundedInterest = Math.round((roundedMaturity - principal) * 100) / 100;
  return { interest: roundedInterest, maturity: roundedMaturity };
}

function recalculateFixedDepositFields(source = 'general') {
  const depositDateEl = document.getElementById('fdDepositDate');
  const maturityDateEl = document.getElementById('fdMaturityDate');
  const tenureYearsEl = document.getElementById('fdTenureYears');
  const tenureMonthsEl = document.getElementById('fdTenureMonths');
  const tenureDaysEl = document.getElementById('fdTenureDays');
  const principal = Number(document.getElementById('fdAmountDeposited')?.value || 0);
  const interestEl = document.getElementById('fdInterestAmount');
  const maturityAmountEl = document.getElementById('fdMaturityAmount');
  if (source === 'tenure' || source === 'deposit') {
    const nextMaturity = fixedDepositAddDuration(depositDateEl?.value || '', {
      years: tenureYearsEl?.value || 0,
      months: tenureMonthsEl?.value || 0,
      days: tenureDaysEl?.value || 0,
    });
    if (nextMaturity && maturityDateEl) maturityDateEl.value = nextMaturity;
  } else if (source === 'maturity') {
    const diff = fixedDepositDurationDiffParts(depositDateEl?.value || '', maturityDateEl?.value || '');
    if (tenureYearsEl) tenureYearsEl.value = diff.years ? String(diff.years) : '0';
    if (tenureMonthsEl) tenureMonthsEl.value = diff.months ? String(diff.months) : '0';
    if (tenureDaysEl) tenureDaysEl.value = diff.days ? String(diff.days) : '0';
  }
  if (source === 'maturityAmount') {
    const maturityValue = Number(maturityAmountEl?.value || 0);
    const interest = Math.round((Math.max(0, maturityValue - principal)) * 100) / 100;
    if (interestEl) interestEl.value = interest.toFixed(2);
    return;
  }
  const values = fixedDepositCompoundedValues();
  if (interestEl) interestEl.value = values.interest ? values.interest.toFixed(2) : '0.00';
  if (maturityAmountEl) maturityAmountEl.value = values.maturity ? values.maturity.toFixed(2) : '0.00';
}

function setFixedDepositPersonFilter(value) {
  _fixedDepositPersonFilter = String(value || 'all');
  _fixedDepositPage = 1;
  if (currentTab === 'banks') renderBankAccounts();
  else renderTrackerGrid();
}

function setFixedDepositStatusFilter(value) {
  _fixedDepositStatusFilter = String(value || 'all');
  _fixedDepositPage = 1;
  if (currentTab === 'banks') renderBankAccounts();
  else renderTrackerGrid();
}

function setFixedDepositExpiryMonthFilter(value) {
  _fixedDepositExpiryMonthFilter = String(value || '').trim();
  _fixedDepositPage = 1;
  if (currentTab === 'banks') renderBankAccounts();
  else renderTrackerGrid();
}

function setFixedDepositNumberSearch(value) {
  _fixedDepositNumberSearch = String(value || '');
  _fixedDepositPage = 1;
  if (currentTab === 'banks') renderBankAccounts();
  else renderTrackerGrid();
}

function setFixedDepositPage(page) {
  _fixedDepositPage = Math.max(1, parseInt(page, 10) || 1);
  if (currentTab === 'banks') renderBankAccounts();
  else renderTrackerGrid();
}

function selectBankFixedDeposit(id = '') {
  _selectedBankFixedDepositId = id ? String(id) : null;
  _showBankFixedDepositsPanel = true;
  renderBankAccounts();
}

function toggleBankFixedDepositsPanel(force = null) {
  if (force === null) _showBankFixedDepositsPanel = !_showBankFixedDepositsPanel;
  else _showBankFixedDepositsPanel = !!force;
  if (!_showBankFixedDepositsPanel) _selectedBankFixedDepositId = null;
  renderBankAccounts();
}

function renderFixedDepositsGrid() {
  const rows = fixedDepositFilteredRows();
  const pageState = fixedDepositPageState(rows);
  const totals = rows.reduce((acc, item) => {
    acc.amount_deposited += Number(item.amount_deposited || 0);
    acc.maturity_amount += Number(item.maturity_amount || 0);
    acc.interest_amount += Number(item.interest_amount || 0);
    acc.count += 1;
    if (String(item.status || '').toLowerCase() === 'expired') acc.expired += 1;
    else acc.ongoing += 1;
    return acc;
  }, { amount_deposited: 0, maturity_amount: 0, interest_amount: 0, count: 0, ongoing: 0, expired: 0 });
  const peopleOptions = ['all', ...(_fixedDepositPeople || [])]
    .map((person) => `<option value="${escHtml(person)}" ${String(person) === String(_fixedDepositPersonFilter) ? 'selected' : ''}>${escHtml(person === 'all' ? 'All people' : person)}</option>`)
    .join('');
  const tableRows = rows.length ? pageState.pageRows.map((item) => `
    <tr>
      <td style="padding:6px 8px;width:94px">
        <div style="display:flex;gap:2px;justify-content:flex-start;white-space:nowrap">
          <button class="btn-d" style="color:var(--green);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="renewFixedDeposit(${item.id})" title="Renew FD" aria-label="Renew FD">${fixedDepositActionIcon('renew')}</button>
          <button class="btn-d" style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="showFixedDepositModal(${item.id})" title="Edit FD" aria-label="Edit FD">${fixedDepositActionIcon('edit')}</button>
          <button class="btn-d" style="color:var(--em);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0" onclick="deleteFixedDeposit(${item.id})" title="Delete FD" aria-label="Delete FD">${fixedDepositActionIcon('delete')}</button>
        </div>
      </td>
      <td style="width:102px">${fixedDepositStatusChip(item.status)}</td>
      <td>${escHtml(item.person_name || '-')}</td>
      <td>${escHtml(item.bank_name || '-')}</td>
      <td style="font-family:var(--mono)">${escHtml(item.fd_number || '-')}</td>
      <td style="text-align:right">${Number(item.interest_rate || 0).toFixed(2)}%</td>
      <td>${escHtml(item.deposit_date || '-')}</td>
      <td>${escHtml(item.maturity_date || '-')}</td>
      <td style="text-align:right;font-weight:600">${fmtCur(item.amount_deposited || 0)}</td>
      <td style="text-align:right;font-weight:600">${fmtCur(item.maturity_amount || 0)}</td>
      <td style="text-align:right">${fmtCur(item.interest_amount || 0)}</td>
      <td style="font-size:12px">${item.notify_enabled || item.email_enabled ? `${Number(item.reminder_days_before || 0)}d before · ${escHtml(String(item.reminder_frequency || 'once'))}` : 'Off'}</td>
    </tr>`).join('') : '<tr><td colspan="12" style="text-align:center;color:var(--t3);padding:18px">No FDs match these filters yet.</td></tr>';

  document.getElementById('main').innerHTML = `
    <div class="tab-content">
      ${renderTrackerToolbar(`
        <button class="btn btn-s btn-sm" onclick="downloadFixedDepositsPdf()">PDF</button>
        <button class="btn btn-s btn-sm" onclick="showFixedDepositImportModal()">Import Excel</button>
        <button class="btn btn-p btn-sm" onclick="showFixedDepositModal()">+ Add FD</button>
      `)}
      <div class="summary-card" style="margin-bottom:18px">
        <div class="summary-top">
          <div>
            <div class="summary-label">FIXED DEPOSITS</div>
            <div class="summary-amount">${fmtCur(totals.maturity_amount || 0)}</div>
            <div class="summary-words">${totals.count} FDs · Deposited ${fmtCur(totals.amount_deposited || 0)} · Interest ${fmtCur(totals.interest_amount || 0)}</div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <div class="count-box"><div class="num">${totals.ongoing}</div><div class="lbl">ongoing</div></div>
            <div class="count-box" style="background:#fff1f1;border:1px solid #f0b8b8;box-shadow:none">
              <div class="num" style="color:#c72626">${totals.expired}</div>
              <div class="lbl" style="color:#a61b1b;opacity:1">expired</div>
            </div>
          </div>
        </div>
      </div>
      <div class="card" style="padding:14px;margin-bottom:16px">
        ${fixedDepositFilterControlsHtml(peopleOptions)}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th style="text-align:right">Action</th>
            <th>Status</th>
            <th>Person</th>
            <th>Bank</th>
            <th>FD No.</th>
            <th style="text-align:right">Rate</th>
            <th>Deposit</th>
            <th>Maturity</th>
            <th style="text-align:right">Deposited</th>
            <th style="text-align:right">Matured</th>
            <th style="text-align:right">Interest</th>
            <th>Reminder</th>
          </tr></thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      ${fixedDepositPaginationHtml(pageState)}
    </div>`;
  repairMojibakeInNode(document.getElementById('main'));
}

async function showFixedDepositModal(id = null, seed = null) {
  const fd = id ? (_fixedDeposits || []).find((item) => String(item.id) === String(id)) : null;
  const source = seed || fd || null;
  const duration = fixedDepositDurationParts(source || {});
  window.__modalClassName = 'modal-wide fixed-deposit-modal-shell';
  bankPopup('fd', fd ? 'Edit Fixed Deposit' : 'Add Fixed Deposit', `
    <div class="fd-modal-shell">
      <div class="fd-modal-scroll">
        <div class="fd-modal-section fd-modal-section-hero">
          <div class="fd-modal-section-title">Account Details</div>
          <div class="fd-modal-grid">
            <label class="fl">Person Name *<input class="fi" id="fdPersonName" value="${escHtml(source?.person_name || '')}" placeholder="e.g. Rahul Sharma"></label>
            <label class="fl">Bank Name *<input class="fi" id="fdBankName" value="${escHtml(source?.bank_name || '')}" placeholder="e.g. SBI, HDFC"></label>
            <label class="fl">FD Number *<input class="fi" id="fdNumber" value="${escHtml(source?.fd_number || '')}" placeholder="FD000XXXX"></label>
            <label class="fl">Interest Rate %<input class="fi" type="number" step="0.01" id="fdInterestRate" value="${escHtml(source?.interest_rate ?? '')}" oninput="recalculateFixedDepositFields()"></label>
          </div>
        </div>
        <div class="fd-modal-section">
          <div class="fd-modal-section-title">Timeline</div>
          <div class="fd-modal-grid fd-modal-grid-tight">
            <label class="fl">Years<input class="fi" type="number" min="0" id="fdTenureYears" value="${escHtml(duration.years)}" oninput="recalculateFixedDepositFields('tenure')"></label>
            <label class="fl">Months<input class="fi" type="number" min="0" id="fdTenureMonths" value="${escHtml(duration.months)}" oninput="recalculateFixedDepositFields('tenure')"></label>
            <label class="fl">Days<input class="fi" type="number" min="0" id="fdTenureDays" value="${escHtml(duration.days)}" oninput="recalculateFixedDepositFields('tenure')"></label>
            <label class="fl">Date of Deposit *<input class="fi" type="date" id="fdDepositDate" value="${escHtml(source?.deposit_date || todayStr())}" oninput="recalculateFixedDepositFields('deposit')"></label>
            <label class="fl full">Date of Maturity *<input class="fi" type="date" id="fdMaturityDate" value="${escHtml(source?.maturity_date || '')}" oninput="recalculateFixedDepositFields('maturity')"></label>
          </div>
        </div>
        <div class="fd-modal-section">
          <div class="fd-modal-section-title">Amounts</div>
          <div class="fd-modal-grid fd-modal-grid-tight">
            <label class="fl">Amount Deposited *<input class="fi" type="number" step="0.01" id="fdAmountDeposited" value="${escHtml(source?.amount_deposited ?? '')}" oninput="recalculateFixedDepositFields()"></label>
            <label class="fl">Interest Amount<input class="fi fd-calculated" type="number" step="0.01" id="fdInterestAmount" value="${escHtml(source?.interest_amount ?? '')}" readonly></label>
            <label class="fl full">Amount Matured<input class="fi" type="number" step="0.01" id="fdMaturityAmount" value="${escHtml(source?.maturity_amount ?? '')}" oninput="recalculateFixedDepositFields('maturityAmount')"></label>
          </div>
          <div class="fd-modal-help">Auto-calculated using quarterly compounding from deposited amount, annual interest rate, and time period.</div>
        </div>
        <div class="fd-modal-section">
          <div class="fd-modal-section-title">Settings</div>
          <div class="fd-setting-list">
            <label class="fd-setting-row">
              <span class="fd-setting-copy"><strong>Active FD</strong><small>Mark this deposit as currently active</small></span>
              <input type="checkbox" id="fdActive" ${source?.is_active !== false ? 'checked' : ''}>
            </label>
            <label class="fd-setting-row">
              <span class="fd-setting-copy"><strong>App notifications</strong><small>Send an in-app reminder before maturity</small></span>
              <input type="checkbox" id="fdNotifyEnabled" ${source?.notify_enabled ? 'checked' : ''} onchange="toggleFixedDepositReminderFields()">
            </label>
            <label class="fd-setting-row">
              <span class="fd-setting-copy"><strong>Email reminders</strong><small>Send reminder emails for maturity</small></span>
              <input type="checkbox" id="fdEmailEnabled" ${source?.email_enabled ? 'checked' : ''} onchange="toggleFixedDepositReminderFields()">
            </label>
          </div>
          <div id="fdReminderFields" class="fd-reminder-wrap" style="${source?.notify_enabled || source?.email_enabled ? '' : 'display:none'}">
            <div class="fd-modal-grid fd-modal-grid-tight">
              <label class="fl">Notify Before (days)<input class="fi" type="number" min="0" max="60" id="fdReminderDaysBefore" value="${escHtml(source?.reminder_days_before ?? 0)}" placeholder="days before"></label>
              <label class="fl">Frequency<select class="fi" id="fdReminderFrequency">
                <option value="once" ${String(source?.reminder_frequency || 'once') === 'once' ? 'selected' : ''}>Once only</option>
                <option value="daily" ${String(source?.reminder_frequency || '') === 'daily' ? 'selected' : ''}>Daily till expire</option>
              </select></label>
              <label class="fd-checkbox-row"><input type="checkbox" id="fdReminderSilent" ${source?.reminder_silent ? 'checked' : ''}> <span>Silent app reminder only</span></label>
            </div>
          </div>
        </div>
      </div>
      <div class="fd-modal-footer">
        <button class="btn btn-p" onclick="saveFixedDeposit(${fd?.id || 'null'})">${fd ? 'Update FD' : 'Add FD'}</button>
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
      </div>
  </div>`);
    requestAnimationFrame(() => {
    const hasSavedMaturityAmount = source && String(source.maturity_amount ?? '').trim() !== '';
    recalculateFixedDepositFields(hasSavedMaturityAmount ? 'maturityAmount' : 'general');
    });
  }

function renewFixedDeposit(id) {
  const fd = (_fixedDeposits || []).find((item) => String(item.id) === String(id));
  if (!fd) return;
  const nextDepositDate = fixedDepositAddDays(fd.maturity_date || '', 1) || todayStr();
  const duration = fixedDepositDurationParts(fd || {});
  const tenureMonths = fixedDepositTotalMonthsFromParts(duration);
  const nextMaturityDate = fixedDepositAddDuration(nextDepositDate, duration);
  showFixedDepositModal(null, {
    person_name: fd.person_name || '',
    bank_name: fd.bank_name || '',
    fd_number: '',
    interest_rate: fd.interest_rate,
    tenure_months: tenureMonths > 0 ? String(tenureMonths) : '',
    tenure_years: duration.years,
    tenure_extra_months: duration.months,
    tenure_days: duration.days,
    deposit_date: nextDepositDate,
    maturity_date: nextMaturityDate || '',
    amount_deposited: Number(fd.maturity_amount || 0) > 0 ? String(fd.maturity_amount) : '',
    maturity_amount: '',
    interest_amount: '',
    notify_enabled: !!fd.notify_enabled,
    email_enabled: !!fd.email_enabled,
    reminder_days_before: fd.reminder_days_before != null ? String(fd.reminder_days_before) : '0',
    reminder_frequency: fd.reminder_frequency || 'once',
    reminder_silent: !!fd.reminder_silent,
    is_active: true,
  });
}

function toggleFixedDepositReminderFields() {
  const enabled = !!document.getElementById('fdNotifyEnabled')?.checked || !!document.getElementById('fdEmailEnabled')?.checked;
  const wrap = document.getElementById('fdReminderFields');
  if (wrap) wrap.style.display = enabled ? '' : 'none';
}

async function saveFixedDeposit(id) {
  const body = {
    person_name: document.getElementById('fdPersonName')?.value?.trim() || '',
    bank_name: document.getElementById('fdBankName')?.value?.trim() || '',
    fd_number: document.getElementById('fdNumber')?.value?.trim() || '',
    interest_rate: document.getElementById('fdInterestRate')?.value || 0,
    tenure_years: document.getElementById('fdTenureYears')?.value || 0,
    tenure_extra_months: document.getElementById('fdTenureMonths')?.value || 0,
    tenure_days: document.getElementById('fdTenureDays')?.value || 0,
    tenure_months: fixedDepositTotalMonthsFromParts({
      years: document.getElementById('fdTenureYears')?.value || 0,
      months: document.getElementById('fdTenureMonths')?.value || 0,
      days: document.getElementById('fdTenureDays')?.value || 0,
    }) || null,
    deposit_date: document.getElementById('fdDepositDate')?.value || '',
    maturity_date: document.getElementById('fdMaturityDate')?.value || '',
    amount_deposited: document.getElementById('fdAmountDeposited')?.value || 0,
    maturity_amount: document.getElementById('fdMaturityAmount')?.value || 0,
    interest_amount: document.getElementById('fdInterestAmount')?.value || 0,
    notify_enabled: document.getElementById('fdNotifyEnabled')?.checked ? 1 : 0,
    email_enabled: document.getElementById('fdEmailEnabled')?.checked ? 1 : 0,
    reminder_days_before: document.getElementById('fdReminderDaysBefore')?.value || 0,
    reminder_frequency: document.getElementById('fdReminderFrequency')?.value || 'once',
    reminder_silent: document.getElementById('fdReminderSilent')?.checked ? 1 : 0,
    is_active: document.getElementById('fdActive')?.checked ? 1 : 0,
  };
  const result = id
    ? await api(`/api/fixed-deposits/${id}`, { method: 'PUT', body })
    : await api('/api/fixed-deposits', { method: 'POST', body });
  if (result?.success || result?.id) {
    closeModal();
    toast(id ? 'FD updated' : 'FD added', 'success');
    await loadBankAccounts();
  } else {
    toast(result?.error || 'Could not save FD', 'error');
  }
}

async function deleteFixedDeposit(id) {
  const item = _fixedDeposits.find(fd=>String(fd.id)===String(id));
  if (!item || !await confirmDialog('Delete fixed deposit ' + escHtml(item.fd_number || item.bank_name) + '?<br><small>This cannot be undone.</small>')) return;
  const result = await api(`/api/fixed-deposits/${id}`, { method: 'DELETE' });
  if (result?.success) {
    toast('FD deleted', 'success');
    await loadBankAccounts();
  } else {
    toast(result?.error || 'Could not delete FD', 'error');
  }
}

function buildFixedDepositImportFormData() {
  const fileInput = document.getElementById('fdImportFile');
  const file = fileInput?.files?.[0] || _fixedDepositImportState.file;
  const personName = document.getElementById('fdImportPersonName')?.value?.trim() || '';
  if (!file) {
    toast('Choose an Excel file first', 'warning');
    return null;
  }
  if (!personName) {
    toast('Person name is required for FD import', 'warning');
    return null;
  }
  const formData = new FormData();
  formData.append('file', file);
  formData.append('person_name', personName);
  return formData;
}

function showFixedDepositImportModal() {
  const previewRows = Array.isArray(_fixedDepositImportState.preview) ? _fixedDepositImportState.preview : [];
  const importPersonValue = _fixedDepositImportState.person_name || (_fixedDepositPersonFilter !== 'all' ? _fixedDepositPersonFilter : '');
  const previewHtml = previewRows.length ? `
    <div style="margin-top:14px;border:1px solid var(--line);border-radius:14px;padding:12px;background:var(--card2)">
      <div style="font-size:13px;font-weight:600;color:var(--t1);margin-bottom:8px">Preview: ${_fixedDepositImportState.count} importable rows${_fixedDepositImportState.skipped ? `, ${_fixedDepositImportState.skipped} skipped` : ''}</div>
      <div style="max-height:220px;overflow:auto">
        <table>
          <thead><tr><th>Bank</th><th>FD No.</th><th>Deposit</th><th>Maturity</th><th style="text-align:right">Deposited</th></tr></thead>
          <tbody>${previewRows.map((row) => `<tr><td>${escHtml(row.bank_name || '-')}</td><td>${escHtml(row.fd_number || '-')}</td><td>${escHtml(row.deposit_date || '-')}</td><td>${escHtml(row.maturity_date || '-')}</td><td style="text-align:right">${fmtCur(row.amount_deposited || 0)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </div>` : '';
  bankPopup('fd', 'Import Fixed Deposits', `
    <div class="fg">
      <label class="fl full">Excel File<input class="fi" type="file" id="fdImportFile" accept=".xlsx,.xls,.ods"></label>
      <label class="fl">Person Name *<input class="fi" id="fdImportPersonName" value="${escHtml(importPersonValue)}" placeholder="Whose FD is this?"></label>
      <div style="font-size:12px;color:var(--t3)">Reads only these columns from your sheet: Bank name, FD no., interest, time period, date of deposit, date of maturity, amount deposited, amount matured, interest. Zero deposited rows are skipped.</div>
    </div>
    ${previewHtml}
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-s" onclick="previewFixedDepositImport()">Preview Import</button>
      <button class="btn btn-p" onclick="importFixedDeposits()">Import FDs</button>
      <button class="btn btn-g" onclick="closeModal()">Close</button>
    </div>`);
}

async function previewFixedDepositImport() {
  const formData = buildFixedDepositImportFormData();
  if (!formData) return;
  const result = await expenseBucketImportApi('/api/fixed-deposits/import-excel/preview', formData);
  if (!result?.success && !Array.isArray(result?.preview)) {
    toast(result?.error || 'Could not preview FD import', 'error');
    return;
  }
  _fixedDepositImportState = {
    preview: Array.isArray(result?.preview) ? result.preview : [],
    count: Number(result?.count || 0),
    skipped: Number(result?.skipped || 0),
    fileName: document.getElementById('fdImportFile')?.files?.[0]?.name || _fixedDepositImportState.fileName || '',
    file: document.getElementById('fdImportFile')?.files?.[0] || _fixedDepositImportState.file || null,
    person_name: document.getElementById('fdImportPersonName')?.value?.trim() || '',
  };
  showFixedDepositImportModal();
}

async function importFixedDeposits() {
  const formData = buildFixedDepositImportFormData();
  if (!formData) return;
  const result = await expenseBucketImportApi('/api/fixed-deposits/import-excel', formData);
  if (result?.success) {
    _fixedDepositImportState = { preview: [], count: 0, skipped: 0, fileName: '', file: null, person_name: '' };
    closeModal();
    toast(`Imported ${Number(result.imported || 0)} FDs${Number(result.skipped || 0) ? `, skipped ${Number(result.skipped || 0)}` : ''}`, 'success');
    await loadBankAccounts();
  } else {
    toast(result?.error || 'Could not import FDs', 'error');
  }
}

const bankPalette = ['#1D4F7A','#2F7A6B','#8E5BA8','#B4533A','#C27C0E','#5C6BC0','#3B7EA1'];
function bankSymbol(key) {
  const paths = {
    edit:'M13 5H4v15h15v-9 M9 15l1-4L19 2l3 3-9 9z',
    delete:'M3 6h18M9 6V3h6v3M5 6l2 15h10l2-15M10 10v7m4-7v7',
    transfer:'M3 7h17l-5-5M21 17H4l5 5',
    account:'M2 9l10-6 10 6H2zM5 12v7m7-7v7m7-7v7M2 21h20',
    history:'M3 12a9 9 0 1 1 3 7M3 5v7h7m2-5v6l4 2',
    fd:'M4 4h16v16H4zM4 9h16M8 2v4m8-4v4M8 15l3 2 5-5',
    money:'M3 6h18v13H3zM15 13a3 3 0 1 1-6 0 3 3 0 1 1 6 0M3 6l14-4v4',
    star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'
  };
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
}

function bankCardHtml(a, index) {
  const id = Number(a.id), free = a.balance - a.min_balance;
  const share = a.balance > 0 ? Math.max(0, 100 * free / a.balance) : 0;
  const initials = a.bank_name.trim().split(/\s+/).map(w => w[0]).join('');
  return `<article class="bk-card ${a.is_default ? 'bk-default' : ''}" id="bankCard_${id}">
    ${a.is_default ? '<div class="bk-ribbon">★ DEFAULT ACCOUNT <span>Used first for expenses</span></div>' : ''}
    <div class="bk-line">
      <span class="bk-logo" style="background:${bankPalette[index % bankPalette.length]}">${escHtml((initials.length > 1 ? initials : a.bank_name).slice(0,3).toUpperCase())}</span>
      <div class="bk-grow"><strong>${escHtml([a.bank_name,a.account_name].filter(Boolean).join(' · '))}</strong><small>${escHtml(a.account_type || '')}</small></div>
      <button title="Edit account" aria-label="Edit account" onclick="showBankModal(${id})">${bankSymbol('edit')}</button>
      <button class="bk-star" title="${a.is_default?'Default account':'Set as default'}" aria-label="Set as default" aria-pressed="${!!a.is_default}" ${a.is_default?'disabled':''} onclick="setDefaultBank(${id})">${bankSymbol('star')}</button>
      <button class="bk-del" title="Delete account" aria-label="Delete account" onclick="deleteBankAccount(${id})">${bankSymbol('delete')}</button>
    </div>
    <div class="bk-value" id="bankBalWrap_${id}" role="button" tabindex="0" title="Click to edit balance" aria-label="Edit balance ${fmtCur(a.balance)}"
      onclick="startBalanceEdit(${id})" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();startBalanceEdit(${id})}">${fmtCur(a.balance)} ${bankSymbol('edit')}</div>
    <div class="bk-track"><i style="width:${share}%"></i><i class="bk-hatch"></i></div>
    <div class="bk-meta"><span><b class="${free<0?'bk-del':''}">${fmtCur(free)}</b> spendable · ${fmtCur(a.min_balance)} locked</span>
    ${free < 1000 ? '<span class="bk-warning">'+(free < 0 ? 'Below minimum' : 'Near minimum')+'</span>' : ''}</div>
    <div class="bk-bottom bk-card-actions">
      <button class="bk-primary" onclick="showBankAddAmount(${id})">+ Add / − Remove</button>
      <button title="Transfer" onclick="showBankTransferModal(${id})">${bankSymbol('transfer')} <span>Transfer</span></button>
      <button title="History" onclick="showBankHistoryModal(${id})">${bankSymbol('history')} <span>History</span></button>
    </div>
  </article>`;
}

function depositTiming(fd) {
  const end = Date.parse(String(fd.maturity_date).slice(0,10));
  const start = Date.parse(String(fd.deposit_date).slice(0,10));
  const left = Math.round((end - Date.parse(todayStr())) / 86400000);
  const expired = fd.status === 'expired' || left < 0;
  const progress = expired ? 100 : end > start ? Math.max(0, Math.min(100,100 - 100 * left / ((end-start) / 86400000))) : 0;
  return {expired, left, progress, soon: !expired && left <= 90};
}

function depositCardHtml(fd) {
  const {expired,left,progress,soon} = depositTiming(fd);
  const id = Number(fd.id);
  return `<article class="bk-card">
    <div class="bk-line"><div class="bk-grow"><strong>${escHtml(fd.bank_name)} · ${escHtml(fd.person_name)}</strong>
      <div>${escHtml(fd.fd_number)} · ${Number(fd.interest_rate).toFixed(2)}% p.a.</div></div>
      <span class="bk-status ${expired||soon?'bk-warning':''}">${expired?'Matured':soon?'Due soon':'Ongoing'}</span></div>
    <div class="bk-stats">${[['Deposited',fd.amount_deposited],['Interest',fd.interest_amount],['At maturity',fd.maturity_amount]].map(([title,n])=>`<div>${title}<b>${fmtCur(n)}</b></div>`).join('')}</div>
    <div class="bk-track"><i style="width:${progress}%"></i></div>
    <div class="bk-line bk-dates">${escHtml(fd.deposit_date || '–')} <b>${expired?'Matured':Number.isFinite(left)?left+' days left':''}</b> ${escHtml(fd.maturity_date || '–')}</div>
    <div class="bk-line bk-bottom"><span class="bk-grow">${fd.notify_enabled || fd.email_enabled ? Number(fd.reminder_days_before)+'d before · '+escHtml(fd.reminder_frequency || 'once') : 'Reminders off'}</span>
      <button onclick="renewFixedDeposit(${id})">↻ Renew</button><button onclick="showFixedDepositModal(${id})">Edit</button>
      <button class="bk-del" aria-label="Delete FD" onclick="deleteFixedDeposit(${id})">${bankSymbol('delete')}</button></div>
  </article>`;
}

function renderBankAccounts() {
  const fd = _showBankFixedDepositsPanel;
  const accounts = [..._bankAccounts].sort((a,b)=>Number(!!b.is_default)-Number(!!a.is_default));
  const sum = (items, field) => items.reduce((v,a)=>v+Number(a[field]||0),0);
  const total = sum(accounts,'balance'), locked = sum(accounts,'min_balance');
  const rows = fd ? fixedDepositFilteredRows() : _fixedDeposits;
  const page = fixedDepositPageState(rows);
  const matured = rows.filter(a=>depositTiming(a).expired).length;
  const maturity = fmtCur(sum(rows,'maturity_amount'));
  const deposited = fmtCur(sum(rows,'amount_deposited'));
  const percent = n => total > 0 ? Math.max(0,n/total*100) : 0;
  const people = ['all',..._fixedDepositPeople].map(p=>`<option value="${escHtml(p)}" ${p===_fixedDepositPersonFilter?'selected':''}>${escHtml(p==='all'?'All people':p)}</option>`).join('');
  const main = document.getElementById('main');
  const search = main.querySelector('.bk-filter input[oninput]');
  const caret = search && document.activeElement === search ? search.selectionStart : null;
  main.innerHTML = `<div class="tab-content bk">
    <div class="bk-line bk-head"><div><small>Money</small><h1>${fd?'Fixed deposits':'Bank accounts'}</h1></div>
      <div class="bk-seg"><button aria-pressed="${!fd}" onclick="toggleBankFixedDepositsPanel(false)">Bank accounts</button><button aria-pressed="${fd}" onclick="toggleBankFixedDepositsPanel(true)">Fixed deposits</button></div></div>
    ${fd ? `<section class="bk-hero"><small>Value at maturity</small><div class="bk-total">${maturity}</div>
      ${rows.length} FDs · Deposited ${deposited} · Interest ${fmtCur(sum(rows,'interest_amount'))}
      <div class="bk-line bk-flags"><span>${rows.length-matured} ongoing</span><span>${matured} matured</span><span>${rows.filter(a=>depositTiming(a).soon).length} due in 90 days</span></div></section>
      <section class="bk-panel"><div class="bk-filter">${fixedDepositFilterControlsHtml(people)}
      <div class="bk-line"><button onclick="downloadFixedDepositsPdf()">PDF</button><button onclick="showFixedDepositImportModal()">Import Excel</button><button class="bk-primary" onclick="showFixedDepositModal()">+ Add FD</button></div></div>
      <div class="bk-grid bk-deposits">${page.pageRows.map(depositCardHtml).join('') || 'No fixed deposits match these filters.'}</div>
      ${fixedDepositPaginationHtml(page)}</section>` :
    `<section class="bk-hero"><div class="bk-line bk-head"><div><small>Spendable balance</small><div class="bk-total">${fmtCur(total-locked)}</div>${escHtml(amountWords(total-locked))}</div>
      <div class="bk-line"><button onclick="showBankTransferModal()">${bankSymbol('transfer')} Transfer</button><button onclick="showBankModal()">+ Add account</button></div></div>
      <div class="bk-track">${accounts.map((a,i)=>`<i style="background:${bankPalette[i%7]};width:${percent(a.balance-a.min_balance)}%"></i>`).join('')}<i class="bk-hatch" style="flex:0 1 ${percent(locked)}%"></i></div>
      <div class="bk-line bk-legend">${accounts.map((a,i)=>`<span><i style="background:${bankPalette[i%7]}"></i>${escHtml(a.bank_name)} ${Math.round(percent(a.balance))}%${a.is_default?' ★ default':''}</span>`).join('')}</div>
      <div class="bk-stats">${[['Total balance',fmtCur(total)],['Locked (min balance)',fmtCur(locked)],['Accounts · FDs',accounts.length+' · '+rows.length]].map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    </section>
    <div class="bk-grid">${accounts.map(bankCardHtml).join('')}<button class="bk-new" onclick="showBankModal()"><span>＋</span>Add bank account</button></div>
    <button class="bk-teaser" onclick="toggleBankFixedDepositsPanel(true)">${bankSymbol('fd')}<span class="bk-grow"><strong>Fixed deposits</strong>${rows.length-matured} ongoing · ${matured} matured · Deposited ${deposited}</span><b>${maturity}</b> Open →</button>`}
  </div>`;
  if (caret !== null && fd) {
    const input = main.querySelector('.bk-filter input[oninput]');
    input.focus({preventScroll:true});
    input.setSelectionRange(caret,caret);
  }
}

function societyMonthLabel(monthKey) {
  const normalized = String(monthKey || '').trim();
  if (!/^\d{4}-\d{2}$/.test(normalized)) return normalized || '-';
  const [year, month] = normalized.split('-').map(Number);
  return `${_MONTHS_LONG[(month || 1) - 1]} ${year}`;
}

function setSocietyMemberFilter(value) {
  _societyMemberFilter = String(value || 'all');
  renderSocietiesPage();
}

function setSocietyMemberSearch(value) {
  _societyMemberSearch = String(value || '');
  renderSocietiesPage();
}

function setSocietyShowInactiveMembers(value) {
  _societyShowInactiveMembers = !!value;
  renderSocietiesPage();
}

function setSocietyTab(value) {
  _societyTab = String(value || 'overview');
  renderSocietiesPage();
}

function societyEntryTypeLabel(type) {
  const value = normalizeSocietyEntryTypeClient(type);
  if (value === 'balance_add') return 'Balance Add';
  if (value === 'balance_subtract') return 'Balance Subtract';
  return 'Expense';
}

function normalizeSocietyEntryTypeClient(type) {
  const raw = String(type || 'expense').trim().toLowerCase().replace(/\s+/g, ' ');
  const compact = raw.replace(/[\s_-]+/g, '');
  if (compact === 'balanceadd' || ['credit', 'add', 'topup', 'top-up', 'top up', 'deposit', 'bank add', 'balance credit'].includes(raw)) return 'balance_add';
  if (compact === 'balancesubtract' || ['debit', 'subtract', 'withdraw', 'withdrawal', 'remove', 'deduct', 'deduction', 'bank subtract', 'balance debit'].includes(raw)) return 'balance_subtract';
  return 'expense';
}

function societyEntryTypeBadge(type) {
  const value = normalizeSocietyEntryTypeClient(type);
  if (value === 'balance_add') return 'background:#e9f5ef;color:#1f734c';
  if (value === 'balance_subtract') return 'background:#fff0ed;color:#b63b2d';
  return 'background:#eef3ff;color:#4869b7';
}

function societyEntryTypeAmount(entry) {
  const type = normalizeSocietyEntryTypeClient(entry?.entry_type || 'expense');
  const amount = Number(entry?.amount || 0);
  if (type === 'balance_subtract') return -amount;
  return amount;
}

function societyMemberContributionValue(member, isAllTime) {
  return Number(isAllTime ? (member?.total_contributed || 0) : (member?.selected_month_amount || 0));
}

const SOCIETY_MAP_PRESETS = {
  raman_enclave_v1: {
    key: 'raman_enclave_v1',
    label: 'Raman Enclave Layout',
    viewBox: '0 0 900 780',
    blocks: [
      { x: 365, y: 47, cw: 90, ch: 39.3, cols: 1, plots: [47, 46, 45, 44, 43, 42, 41] },
      { x: 490, y: 47, cw: 93, ch: 45.833, cols: 1, plots: [48, 49, 50, 51, 52, 53] },
      { x: 588, y: 47, cw: 50, ch: 45.833, cols: 1, plots: [{ id: 'SHOP1', label: 'S-1', kind: 'shop' }, { id: 'SHOP2', label: 'S-2', kind: 'shop' }] },
      { x: 583, y: 184.5, cw: 102, ch: 45.833, cols: 1, plots: [56, 55, 54] },
      { x: 525, y: 345, cw: 85, ch: 32.3, cols: 1, plots: [85, 86, 87, 88, 89, 90, 91, 92, 93, 94] },
      { x: 610, y: 345, cw: 75, ch: 32.3, cols: 1, plots: [84, 83, 82, 81, 80, 79, 78, 77, 76, 75] },
      { x: 525, y: 669, cw: 53.333, ch: 26, cols: 3, plots: [{ id: 'SHOP3', label: 'S-3', kind: 'shop' }, { id: 'SHOP4', label: 'S-4', kind: 'shop' }, { id: 'SHOP5', label: 'S-5', kind: 'shop' }] },
      { x: 735, y: 172, cw: 73, ch: 27.6, cols: 1, plots: [57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74] },
      { x: 30, y: 347, cw: 30.667, ch: 80, cols: 7, plots: [40, 39, 38, 37, 36, 35, 34] },
      { x: 275.333, y: 347, cw: 30.667, ch: 80, cols: 7, plots: [33, 32, 31, 30, 29, 28, 27] },
      { x: 30, y: 427, cw: 30.667, ch: 70, cols: 7, plots: [13, 14, 15, 16, 17, 18, 19] },
      { x: 275.333, y: 427, cw: 30.667, ch: 70, cols: 7, plots: [20, 21, 22, 23, 24, 25, 26] },
      { x: 30, y: 527, cw: 35.385, ch: 70, cols: 5, plots: [12, 11, 10, 9, 8] },
      { x: 242.31, y: 527, cw: 35.385, ch: 70, cols: 7, plots: [7, 6, 5, 4, 3, 2, 1] },
    ],
    parks: [
      { x: 244.667, y: 347, w: 30.667, h: 150, label: 'PARK' },
      { x: 206.92, y: 527, w: 35.385, h: 70, label: 'PARK' },
    ],
    roads: [
      { x: 455, y: 47, w: 35, h: 275, label: 'ROAD', vertical: true },
      { x: 490, y: 345, w: 35, h: 323, label: 'ROAD', vertical: true },
      { x: 685, y: 172, w: 50, h: 496, label: 'ROAD', vertical: true },
      { x: 30, y: 322, w: 655, h: 23, label: 'ROAD' },
      { x: 30, y: 497, w: 460, h: 30, label: 'ROAD' },
      { x: 365, y: 5, w: 315, h: 42, label: 'ROAD' },
    ],
    diagRoads: [
      { cx: 815, cy: 702, w: 430, h: 44, deg: -13, label: 'ROAD' },
    ],
    floorPlots: { 1: ['SF', 'FF', 'GF'], 87: ['SF', 'FF', 'GF'] },
  },
};

let _societyMapSelection = { societyId: null, plotNo: null, floorCode: '' };

function societyMapPlotMeta(plot) {
  if (plot && typeof plot === 'object' && !Array.isArray(plot)) {
    const id = String(plot.id || plot.label || '').trim();
    const label = String(plot.label || plot.id || '').trim() || id || '-';
    const kind = String(plot.kind || 'house').trim().toLowerCase() === 'shop' ? 'shop' : 'house';
    return { id: id || label, label, kind };
  }
  const label = String(plot || '').trim() || '-';
  return { id: label, label, kind: 'house' };
}

function societyMapConfiguredFloorPlots(society = {}, preset = null) {
  if (Array.isArray(society?.map_floor_plots)) return [...new Set(society.map_floor_plots.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0))].sort((a, b) => a - b);
  const fallbackPreset = preset || getSocietyMapPreset(society);
  return Object.keys(fallbackPreset?.floorPlots || {}).map(Number).filter((item) => Number.isInteger(item) && item > 0).sort((a, b) => a - b);
}

function societyMapShowShops(society = {}) {
  return society?.show_shops_in_map !== false;
}

function getSocietyMapPreset(society = {}) {
  const key = String(society?.map_layout_key || '').trim();
  if (key && SOCIETY_MAP_PRESETS[key]) return SOCIETY_MAP_PRESETS[key];
  const fallbackName = String(society?.name || '').trim().toLowerCase();
  if (!key && fallbackName === 'raman enclave') return SOCIETY_MAP_PRESETS.raman_enclave_v1;
  return null;
}

function societyMapNormalizeLabel(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function societyMapFloorAliases(code = '') {
  const normalized = String(code || '').trim().toUpperCase();
  if (normalized === 'GF') return ['gf', 'ground', 'ground floor', 'groundfloor'];
  if (normalized === 'FF') return ['ff', 'first', 'first floor', 'firstfloor'];
  if (normalized === 'SF') return ['sf', 'second', 'second floor', 'secondfloor', 'terrace'];
  return [];
}

function societyMapShopAliases(meta = {}) {
  const label = societyMapNormalizeLabel(meta.label || meta.id || '');
  const id = societyMapNormalizeLabel(meta.id || '');
  const digits = ((label.match(/\d+/g) || [])[0]) || ((id.match(/\d+/g) || [])[0]) || '';
  const aliases = new Set([label, id].filter(Boolean));
  if (digits) {
    aliases.add(`shop ${digits}`);
    aliases.add(`shop${digits}`);
    aliases.add(`s ${digits}`);
    aliases.add(`s${digits}`);
  }
  return [...aliases];
}

function societyMapMemberForPlot(members = [], plotNo, floorCode = '', plotKind = 'house', plotLabel = '') {
  const plotNumber = Number(plotNo || 0);
  const meta = { id: plotNo, label: plotLabel || plotNo, kind: plotKind };
  if (plotKind === 'shop') {
    const shopAliases = societyMapShopAliases(meta);
    const scoredShops = (members || []).map((member) => {
      const label = societyMapNormalizeLabel(member?.unit_label || '');
      if (!label) return null;
      const propertyType = String(member?.property_type || '').trim().toLowerCase();
      const hasShopWord = label.includes('shop') || propertyType === 'shop';
      const aliasMatch = shopAliases.some((alias) => alias && (label === alias || label.includes(alias)));
      if (!hasShopWord && !aliasMatch) return null;
      let score = 10;
      if (propertyType === 'shop') score += 14;
      if (aliasMatch) score += 20;
      if (label === shopAliases[0]) score += 8;
      if (member?.is_active !== false) score += 4;
      return { member, score };
    }).filter(Boolean);
    scoredShops.sort((a, b) => b.score - a.score || String(a.member?.unit_label || '').localeCompare(String(b.member?.unit_label || '')));
    return scoredShops[0]?.member || null;
  }
  if (!(plotNumber > 0)) return null;
  const normalizedFloor = String(floorCode || '').trim().toUpperCase();
  const floorAliases = societyMapFloorAliases(normalizedFloor);
  const hasKnownFloor = (label) => ['gf', 'ground', 'ff', 'first', 'sf', 'second'].some((token) => label.includes(token));
  const scored = (members || []).map((member) => {
    const label = societyMapNormalizeLabel(member?.unit_label || '');
    const numbers = (label.match(/\d+/g) || []).map(Number);
    if (!numbers.includes(plotNumber)) return null;
    let score = 10;
    if (numbers[0] === plotNumber) score += 8;
    if (label === String(plotNumber)) score += 20;
    if (label.startsWith(`${plotNumber} `) || label.endsWith(` ${plotNumber}`)) score += 6;
    if (member?.is_active !== false) score += 4;
    if (normalizedFloor) {
      const floorMatch = floorAliases.some((alias) => label.includes(alias));
      if (!floorMatch && !label.includes(normalizedFloor.toLowerCase())) return null;
      score += 12;
    } else if (hasKnownFloor(label)) {
      score -= 8;
    }
    return { member, score };
  }).filter(Boolean);
  scored.sort((a, b) => b.score - a.score || String(a.member?.unit_label || '').localeCompare(String(b.member?.unit_label || '')));
  return scored[0]?.member || null;
}

function societyMapPlotStatus(member, isAllTime) {
  if (!member) return 'blank';
  if (member.is_active === false && societyMemberContributionValue(member, isAllTime) <= 0) return 'blank';
  if (isAllTime) return Number(member.total_contributed || 0) > 0 ? 'paid' : 'unpaid';
  if (String(member.selected_month_status || '').toLowerCase() === 'paid') return 'paid';
  return 'unpaid';
}

function societyMapPaymentLabel(member, isAllTime) {
  if (!member) return 'Empty Plot';
  if (isAllTime) return Number(member.total_contributed || 0) > 0 ? 'Paid sometime' : 'No payment yet';
  const requestStatus = String(member.selected_month_request_status || '').toLowerCase();
  if (requestStatus === 'pending') return 'Approval pending';
  if (requestStatus === 'rejected') return 'Rejected';
  if (String(member.selected_month_status || '').toLowerCase() === 'paid') return 'Paid';
  if (Number(member.selected_month_due || 0) <= 0) return 'No due set';
  return 'Not paid';
}

function societyMapActiveSelectionKey() {
  return `${String(_societyMapSelection.plotNo || '').trim()}:${String(_societyMapSelection.floorCode || '').trim().toUpperCase()}`;
}

function societyMapPlotCardMarkup(detail, plotNo, floorCode = '', plotKind = 'house', plotLabel = '') {
  const member = societyMapMemberForPlot(detail?.members || [], plotNo, floorCode, plotKind, plotLabel);
  const isAllTime = _societyRange === 'all';
  const amountPaid = member ? societyMemberContributionValue(member, isAllTime) : 0;
  const totalPaid = Number(member?.total_contributed || 0);
  const floorLabelMap = { GF: 'Ground Floor', FF: 'First Floor', SF: 'Second Floor' };
  const floorLabel = floorCode ? (floorLabelMap[String(floorCode).toUpperCase()] || String(floorCode).toUpperCase()) : '';
  const badgeClass = societyMapPlotStatus(member, isAllTime);
  const titleLabel = String(plotLabel || plotNo || '-');
  const kickerLabel = plotKind === 'shop' ? 'Shop No.' : 'House No.';
  const emptyLabel = plotKind === 'shop' ? 'Empty Shop' : 'Empty Plot';
  const statusLabel = member ? societyMapPaymentLabel(member, isAllTime) : emptyLabel;
  return `
    <div class="society-layout-card-shell">
      <div class="society-layout-card-head">
        <div class="society-layout-card-no">
          <div class="society-layout-card-kicker">${escHtml(kickerLabel)}</div>
          <div class="society-layout-card-title">${escHtml(titleLabel)}</div>
          ${floorLabel ? `<div class="society-layout-card-floor">${escHtml(floorLabel)}</div>` : ''}
        </div>
        <div class="society-layout-card-primary">
          <div class="society-layout-card-field">
            <span>Name</span>
            <strong>${escHtml(member ? societyMemberDisplayLabel(member) : emptyLabel)}</strong>
          </div>
          <div class="society-layout-card-field">
            <span>Current status</span>
            <strong><span class="society-layout-card-badge ${badgeClass}">${escHtml(statusLabel)}</span></strong>
          </div>
        </div>
      </div>
      <div class="society-layout-card-grid society-layout-card-grid-compact">
        <div class="society-layout-card-stat">
          <span>${isAllTime ? 'Total paid' : 'This month paid'}</span>
          <strong>${member ? fmtCur(amountPaid) : '-'}</strong>
        </div>
        <div class="society-layout-card-stat">
          <span>All-time paid</span>
          <strong>${member ? fmtCur(totalPaid) : '-'}</strong>
        </div>
      </div>
      <div class="society-layout-card-field">
        <span>Phone</span>
        <strong>${escHtml(member ? societyMemberPhoneDisplay(member) : '-')}</strong>
      </div>
    </div>`;
}

function renderSocietyMapSection(detail) {
  const preset = getSocietyMapPreset(detail?.society || {});
  if (!preset) {
    return `
      <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--t3);font-weight:800;padding-left:4px">Society Map</div>
      <div class="card" style="padding:22px">
        <div style="font-size:16px;font-weight:900;color:var(--t1)">No map layout added yet</div>
        <div style="font-size:13px;color:var(--t3);margin-top:8px;line-height:1.6">Open Edit Society and choose a map layout to show a tappable society view in web and mobile.</div>
      </div>`;
  }
  const isAllTime = _societyRange === 'all';
  const showShops = societyMapShowShops(detail?.society || {});
  const configuredFloorPlots = societyMapConfiguredFloorPlots(detail?.society || {}, preset);
  const floorPlots = Object.fromEntries(configuredFloorPlots.map((plotNo) => [plotNo, ['SF', 'FF', 'GF']]));
  const plotKey = societyMapActiveSelectionKey();
  const roads = (preset.roads || []).map((road) => {
    const cx = road.x + (road.w / 2);
    const cy = road.y + (road.h / 2);
    return `
      <rect x="${road.x}" y="${road.y}" width="${road.w}" height="${road.h}" class="society-layout-road" rx="2"></rect>
      <text x="${cx}" y="${cy}" class="society-layout-roadlabel" ${road.vertical ? `transform="rotate(-90 ${cx} ${cy})"` : ''}>${escHtml(road.label)}</text>`;
  }).join('');
  const diagRoads = (preset.diagRoads || []).map((road) => `
    <g transform="rotate(${road.deg} ${road.cx} ${road.cy})">
      <rect x="${road.cx - (road.w / 2)}" y="${road.cy - (road.h / 2)}" width="${road.w}" height="${road.h}" class="society-layout-road" rx="2"></rect>
      <text x="${road.cx}" y="${road.cy}" class="society-layout-roadlabel">${escHtml(road.label)}</text>
    </g>`).join('');
  const parks = (preset.parks || []).map((park) => {
    const cx = park.x + (park.w / 2);
    const cy = park.y + (park.h / 2);
    return `
      <rect x="${park.x}" y="${park.y}" width="${park.w}" height="${park.h}" class="society-layout-park" rx="2"></rect>
      <text x="${cx}" y="${cy}" class="society-layout-parklabel" ${park.h > park.w ? `transform="rotate(-90 ${cx} ${cy})"` : ''}>${escHtml(park.label)}</text>`;
  }).join('');
  const plots = (preset.blocks || []).map((block) => (block.plots || []).filter((plotEntry) => {
    const plotMeta = societyMapPlotMeta(plotEntry);
    return showShops || plotMeta.kind !== 'shop';
  }).map((plotEntry, index) => {
    const plotMeta = societyMapPlotMeta(plotEntry);
    const plotNo = plotMeta.id;
    const plotLabel = plotMeta.label;
    const plotKind = plotMeta.kind;
    const col = index % Number(block.cols || 1);
    const row = Math.floor(index / Number(block.cols || 1));
    const x = Number(block.x) + (col * Number(block.cw));
    const y = Number(block.y) + (row * Number(block.ch));
    const floors = floorPlots[plotNo];
    if (Array.isArray(floors) && floors.length) {
      const vertical = Number(block.ch) >= Number(block.cw);
      const floorMarkup = floors.map((floorCode, floorIndex) => {
        const width = vertical ? Number(block.cw) : (Number(block.cw) / floors.length);
        const height = vertical ? (Number(block.ch) / floors.length) : Number(block.ch);
        const fx = vertical ? x : (x + (floorIndex * width));
        const fy = vertical ? (y + (floorIndex * height)) : y;
        const member = societyMapMemberForPlot(detail?.members || [], plotNo, floorCode, plotKind, plotLabel);
        const plotStatus = societyMapPlotStatus(member, isAllTime);
        const isActive = plotKey === `${plotNo}:${String(floorCode).toUpperCase()}`;
        const cx = fx + (width / 2);
        const cy = fy + (height / 2);
        const numberSize = Math.max(6, Math.min(9, height * 0.26)).toFixed(1);
        const codeSize = Math.max(8, Math.min(12, height * 0.34)).toFixed(1);
        return `
          <g class="society-layout-plot ${plotStatus}${isActive ? ' active' : ''}" data-plot-key="${plotNo}:${String(floorCode).toUpperCase()}" data-plot-no="${plotNo}" data-plot-label="${escHtml(plotLabel)}" data-plot-kind="${plotKind}" data-floor-code="${String(floorCode).toUpperCase()}" tabindex="0" role="button" aria-label="${plotKind === 'shop' ? 'Shop' : 'House'} ${escHtml(plotLabel)}, ${escHtml(String(floorCode).toUpperCase())}">
            <rect x="${fx}" y="${fy}" width="${width}" height="${height}" rx="1"></rect>
            <text x="${cx}" y="${cy}">
              <tspan x="${cx}" dy="-0.3em" font-size="${numberSize}" font-weight="500">${escHtml(plotLabel)}</tspan>
              <tspan x="${cx}" dy="1.05em" font-size="${codeSize}" font-weight="800">${escHtml(String(floorCode).toUpperCase())}</tspan>
            </text>
          </g>`;
      }).join('');
      return `${floorMarkup}<rect x="${x}" y="${y}" width="${block.cw}" height="${block.ch}" rx="2" fill="none" stroke="#20382f" stroke-width="1.6" pointer-events="none"></rect>`;
    }
    const member = societyMapMemberForPlot(detail?.members || [], plotNo, '', plotKind, plotLabel);
    const plotStatus = societyMapPlotStatus(member, isAllTime);
    const isActive = plotKey === `${plotNo}:`;
    const fontSize = Math.min(plotKind === 'shop' ? 13 : 15, Math.max(plotKind === 'shop' ? 8 : 10, Number(block.cw) * (plotKind === 'shop' ? 0.28 : 0.42)));
    return `
      <g class="society-layout-plot ${plotStatus}${isActive ? ' active' : ''}" data-plot-key="${plotNo}:" data-plot-no="${plotNo}" data-plot-label="${escHtml(plotLabel)}" data-plot-kind="${plotKind}" data-floor-code="" tabindex="0" role="button" aria-label="${plotKind === 'shop' ? 'Shop' : 'House'} ${escHtml(plotLabel)}">
        <rect x="${x}" y="${y}" width="${block.cw}" height="${block.ch}" rx="2"></rect>
        <text x="${x + (Number(block.cw) / 2)}" y="${y + (Number(block.ch) / 2)}" font-size="${fontSize.toFixed(0)}">${escHtml(plotLabel)}</text>
      </g>`;
  }).join('')).join('');
  const selectedPlotNo = String(_societyMapSelection.plotNo || '').trim() || '47';
  const selectedFloorCode = String(_societyMapSelection.floorCode || '').trim().toUpperCase();
  const selectedPlotMeta = (preset.blocks || []).flatMap((block) => block.plots || []).map((plot) => societyMapPlotMeta(plot)).find((plot) => String(plot.id) === selectedPlotNo) || societyMapPlotMeta(selectedPlotNo);
  const mapCard = societyMapPlotCardMarkup(detail, selectedPlotNo, selectedFloorCode, selectedPlotMeta.kind, selectedPlotMeta.label);
  return `
    <div class="society-layout-shell card">
      <div class="society-layout-canvas-wrap">
        <div class="society-layout-stage">
          <svg id="societyMapSvg" class="society-layout-svg" viewBox="${preset.viewBox}" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="societyLayoutHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="#fcfaf3"></rect>
                <line x1="0" y1="0" x2="0" y2="6" stroke="#d8d0b8" stroke-width="2.2"></line>
              </pattern>
            </defs>
            ${roads}
            ${diagRoads}
            ${parks}
            ${plots}
          </svg>
          <div id="societyMapCard" class="society-layout-card society-layout-card-floating">${mapCard}</div>
          <div class="society-layout-legend society-layout-legend-floating">
            <span><i class="paid"></i>Paid</span>
            <span><i class="unpaid"></i>Not Paid</span>
            <span><i class="blank"></i>Empty Plot</span>
          </div>
        </div>
      </div>
    </div>`;
}

function setupSocietyMapInteractions() {
  const mapCard = document.getElementById('societyMapCard');
  if (!mapCard || !_societyDetail?.society) return;
  const societyId = Number(_societyDetail.society.id || 0);
  const plots = Array.from(document.querySelectorAll('.society-layout-plot[data-plot-key]'));
  if (!plots.length) return;
  const activate = (plotNo, floorCode = '') => {
    const activePlot = plots.find((plot) => String(plot.dataset.plotKey || '') === `${String(plotNo || '').trim()}:${String(floorCode || '').trim().toUpperCase()}`);
    _societyMapSelection = {
      societyId,
      plotNo: String(plotNo || '').trim(),
      floorCode: String(floorCode || '').trim().toUpperCase(),
    };
    mapCard.innerHTML = societyMapPlotCardMarkup(_societyDetail, plotNo, floorCode, String(activePlot?.dataset.plotKind || 'house'), String(activePlot?.dataset.plotLabel || plotNo || ''));
    const targetKey = societyMapActiveSelectionKey();
    plots.forEach((plot) => plot.classList.toggle('active', String(plot.dataset.plotKey || '') === targetKey));
  };
  plots.forEach((plot) => {
    const open = () => activate(plot.dataset.plotNo, plot.dataset.floorCode);
    plot.addEventListener('click', open);
    plot.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
  const hasMatchingSelection = _societyMapSelection.societyId === societyId
    && plots.some((plot) => String(plot.dataset.plotKey || '') === societyMapActiveSelectionKey());
  if (hasMatchingSelection) {
    activate(_societyMapSelection.plotNo, _societyMapSelection.floorCode);
    return;
  }
  const firstFilled = plots.find((plot) => !plot.classList.contains('blank')) || plots[0];
  if (firstFilled) activate(firstFilled.dataset.plotNo, firstFilled.dataset.floorCode);
}

function societyMapPrintHtml(detail, { mobile = false } = {}) {
  const monthKey = String(detail?.selected_month || _societyMonth || '').trim();
  const monthLabel = societyMonthLabel(monthKey);
  const previousRange = _societyRange;
  let mapHtml = '';
  try {
    _societyRange = 'month';
    mapHtml = renderSocietyMapSection(detail);
  } finally {
    _societyRange = previousRange;
  }
  const title = `${detail?.society?.name || 'Society'} Map`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(title)}</title>
  <link rel="stylesheet" href="/css/app.css?v=20260419a">
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #ffffff;
      color: #20382f;
      font-family: "DM Sans", "Segoe UI", Arial, sans-serif;
      padding: 16px;
    }
    .print-page {
      max-width: 1200px;
      margin: 0 auto;
    }
    .print-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      padding-bottom: 12px;
      border-bottom: 2px solid #d9e4dc;
      margin-bottom: 14px;
    }
    .print-title {
      font-size: 26px;
      font-weight: 900;
      color: #145a3c;
      line-height: 1.1;
    }
    .print-sub {
      margin-top: 6px;
      font-size: 13px;
      color: #5f6f67;
    }
    .print-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 14px;
      border-radius: 999px;
      background: #eef8f1;
      border: 1px solid #d5e6da;
      font-size: 12px;
      font-weight: 800;
      color: #145a3c;
      text-transform: uppercase;
      letter-spacing: .08em;
      white-space: nowrap;
    }
    .society-layout-shell {
      border: none !important;
      box-shadow: none !important;
      background: #fcfaf5 !important;
    }
    .society-layout-canvas-wrap {
      overflow: visible !important;
      padding: 0 !important;
    }
    .society-layout-stage {
      min-width: 0 !important;
      width: ${mobile ? '920px' : '1120px'};
      max-width: 100%;
      margin: 0 auto;
    }
    .society-layout-svg {
      width: 100% !important;
      height: auto !important;
      display: block !important;
    }
    .society-layout-card-floating {
      left: ${mobile ? '2.8%' : '3.2%'} !important;
      top: ${mobile ? '2.8%' : '3.6%'} !important;
      width: ${mobile ? '38%' : '36.5%'} !important;
      height: ${mobile ? '36%' : '35.5%'} !important;
      max-width: none !important;
    }
    .society-layout-legend-floating {
      left: ${mobile ? '4%' : '4.3%'} !important;
      top: ${mobile ? '80.5%' : '79.8%'} !important;
    }
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
    @media print {
      body { padding: 0; }
      .print-page { max-width: none; }
    }
  </style>
</head>
<body>
  <div class="print-page">
    <div class="print-head">
      <div>
        <div class="print-title">${escHtml(title)}</div>
        <div class="print-sub">${escHtml(detail?.society?.location || 'Society layout map')} · Selected month: ${escHtml(monthLabel)}</div>
      </div>
      <div class="print-badge">${mobile ? 'Mobile Map PDF' : 'Map PDF'}</div>
    </div>
    ${mapHtml}
  </div>
  <script>window.onload=function(){setTimeout(function(){window.focus();window.print();},120)};<\/script>
</body>
</html>`;
}

function societyMapSinglePagePrintHtml(detail, { mobile = false } = {}) {
  const previousRange = _societyRange;
  let mapHtml = '';
  try {
    _societyRange = 'month';
    mapHtml = renderSocietyMapSection(detail);
  } finally {
    _societyRange = previousRange;
  }
  const title = `${detail?.society?.name || 'Society'} Map`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(title)}</title>
  <link rel="stylesheet" href="/css/app.css?v=20260419a">
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #ffffff;
      color: #20382f;
      font-family: "DM Sans", "Segoe UI", Arial, sans-serif;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .print-page {
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .print-scale {
      width: ${mobile ? '1000px' : '1160px'};
      max-width: none;
      transform-origin: center center;
      transform: scale(${mobile ? '0.76' : '0.78'});
    }
    .society-layout-shell {
      border: none !important;
      box-shadow: none !important;
      background: #fcfaf5 !important;
      width: 100% !important;
      max-width: none !important;
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    .society-layout-canvas-wrap {
      overflow: hidden !important;
      padding: 0 !important;
      background: #fcfaf5 !important;
    }
    .society-layout-stage {
      min-width: 0 !important;
      width: ${mobile ? '1000px' : '1160px'} !important;
      max-width: none !important;
      margin: 0 auto;
    }
    .society-layout-svg {
      width: 100% !important;
      height: auto !important;
      display: block !important;
    }
    .society-layout-card-floating {
      left: ${mobile ? '2.8%' : '3.2%'} !important;
      top: ${mobile ? '3%' : '3.6%'} !important;
      width: ${mobile ? '38%' : '36.5%'} !important;
      height: ${mobile ? '36%' : '35.5%'} !important;
      max-width: none !important;
    }
    .society-layout-card-shell {
      box-shadow: 0 8px 22px rgba(32,56,47,.08) !important;
    }
    .society-layout-legend-floating {
      left: ${mobile ? '4%' : '4.3%'} !important;
      top: ${mobile ? '80.2%' : '79.6%'} !important;
    }
    @page {
      size: A4 landscape;
      margin: 3mm;
    }
  </style>
</head>
<body>
  <div class="print-page">
    <div class="print-scale" aria-label="${escHtml(title)}">${mapHtml}</div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.focus();window.print();},120)};<\/script>
</body>
</html>`;
}

function printSocietyMapPdf({ mobile = false } = {}) {
  if (_societyDetail?.society?.show_map_in_portal === false) {
    toast('Map access is disabled for this society.', 'warning');
    return;
  }
  if (mobile && typeof downloadSocietyMobileMapPdf === 'function') {
    return downloadSocietyMobileMapPdf();
  }
  if (!mobile && typeof downloadSocietyMapPdf === 'function') {
    return downloadSocietyMapPdf();
  }
  if (!_societyDetail?.society) return;
  toast('Map PDF download is not available right now.', 'warning');
}

function printSocietyDesktopMapPdf() {
  printSocietyMapPdf();
}

function printSocietyMobileMapPdf() {
  printSocietyMapPdf({ mobile: true });
}

function societyMemberShouldShow(member, isAllTime) {
  if (!member) return false;
  return member.is_active !== false || societyMemberContributionValue(member, isAllTime) > 0;
}

function societyMemberDisplayLabel(member) {
  const name = String(member?.member_name || 'Member').trim() || 'Member';
  return member?.is_active === false ? `${name} (Inactive)` : name;
}

function societyMemberPhoneList(member) {
  const extras = Array.isArray(member?.phone_numbers) ? member.phone_numbers : [];
  const primary = String(member?.phone_number || '').trim();
  return [...new Set([primary, ...extras].map((value) => String(value || '').trim()).filter(Boolean))];
}

function societyMemberPhoneDisplay(member) {
  const phones = societyMemberPhoneList(member);
  return phones.length ? phones.join(', ') : '-';
}

function parseSocietyMemberPhoneInput(value) {
  return [...new Set(String(value || '').split(/[\n,;|]+/g).map((item) => item.trim()).filter(Boolean))];
}

function setSocietyRequestFilter(value) {
  _societyRequestFilter = String(value || 'all');
  renderSocietiesPage();
}

function setSocietyRequestSearch(value) {
  _societyRequestSearch = String(value || '');
  renderSocietiesPage();
}

function setSocietyMembersView(value) {
  _societyMembersView = String(value || 'list') === 'map' ? 'map' : 'list';
  _societyTab = 'members';
  renderSocietiesPage();
}

let _societyFunctionTab = 'con';
let _societyFunctionMode = 'all';
let _societyFunctionSort = 'date';
let _societyFunctionEntrySearch = '';

function setSocietyFunctionSearch(value) {
  _societyFunctionSearch = String(value || '');
  renderSocietiesPage();
}

function setSocietyFunctionExpenseSearch(value) { setSocietyFunctionEntrySearch(value); }
function setSocietyFunctionContributorSearch(value) { setSocietyFunctionEntrySearch(value); }

function setSocietyFunctionEntrySearch(value) {
  _societyFunctionEntrySearch = String(value || '');
  renderSocietiesPage();
}

function setSocietyFunctionDetailTab(value) {
  _societyFunctionTab = ['con', 'exp', 'sum'].includes(value) ? value : 'con';
  _societyFunctionMode = 'all';
  _societyFunctionEntrySearch = '';
  renderSocietiesPage();
}

function setSocietyFunctionMode(value) {
  _societyFunctionMode = String(value || 'all');
  renderSocietiesPage();
}

function setSocietyFunctionSort(value) {
  _societyFunctionSort = ['date', 'amt', 'az'].includes(value) ? value : 'date';
  renderSocietiesPage();
}

function openSocietyFunctionDetail(functionId) {
  const nextId = String(functionId || '').trim();
  if (String(_societyFunctionExpandedId || '') !== nextId) {
    _societyFunctionTab = 'con';
    _societyFunctionMode = 'all';
    _societyFunctionEntrySearch = '';
  }
  _societyFunctionExpandedId = nextId || null;
  _societyTab = 'functions';
  renderSocietiesPage();
  document.querySelector('.scf-switch')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function closeSocietyFunctionDetail() {
  _societyFunctionExpandedId = null;
  _societyFunctionEntrySearch = '';
  renderSocietiesPage();
}

function toggleSocietyFunctionExpanded(functionId) {
  if (String(_societyFunctionExpandedId || '') === String(functionId || '')) closeSocietyFunctionDetail();
  else openSocietyFunctionDetail(functionId);
}

function societyFunctionDayMonth(value) {
  const iso = String(value || '').slice(0, 10);
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { day: '—', month: '', short: '' };
  const month = date.toLocaleString('en', { month: 'short' });
  return { day: String(date.getDate()), month, short: `${date.getDate()} ${month}` };
}

function societyFunctionInitials(name) {
  return String(name || '?').trim().split(/\s+/).map((word) => word.charAt(0)).slice(0, 2).join('').toUpperCase() || '?';
}

function societyFunctionWhatsAppText(item) {
  const society = _societyDetail?.society || {};
  return [
    `${item.function_name} · ${fmtDate(item.function_date)}`,
    [society.name, society.location].filter(Boolean).join(', '),
    '',
    `Collected: ${fmtCur(item.total_contribution || 0)} (${Number(item.contributor_count || 0)} contributors)`,
    `Spent: ${fmtCur(item.total_expense || 0)} (${Number(item.expense_count || 0)} expenses)`,
    `Balance: ${fmtCur(item.net_amount || 0)}`,
    '',
    'Thank you all for your seva 🙏',
  ].filter((line, index) => index !== 1 || line).join('\n');
}

function shareSocietyFunctionWhatsApp(functionId) {
  const item = (_societyDetail?.functions || []).find((entry) => String(entry.id) === String(functionId));
  if (!item) return;
  const text = societyFunctionWhatsAppText(item);
  openSocietyForm('function', 'Share summary', 'Post it in the society WhatsApp group', `
    <div class="scf-wa"><div>${escHtml(text)}</div></div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p scf-wa-btn" onclick="window.open('https://wa.me/?text='+encodeURIComponent(${escHtml(JSON.stringify(text))}),'_blank');closeModal()">Open WhatsApp</button>
      <button class="btn btn-s" onclick="navigator.clipboard&&navigator.clipboard.writeText(${escHtml(JSON.stringify(text))}).then(()=>toast('Summary copied','success'))">Copy</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

function societyFunctionMenuHtml(id) {
  return `
    <button onclick="this.closest('details').open=false;showSocietyFunctionModal(${id})">Edit function</button>
    <button onclick="this.closest('details').open=false;shareSocietyFunctionWhatsApp(${id})">Share on WhatsApp</button>
    <button onclick="this.closest('details').open=false;downloadSocietyFunctionPdf(${id})">Download PDF</button>
    <button onclick="this.closest('details').open=false;downloadSocietyFunctionExcel(${id})">Download Excel</button>
    <button class="scf-danger" onclick="this.closest('details').open=false;deleteSocietyFunction(${id})">Delete function</button>`;
}

function societyFunctionStatusClass(status) {
  const value = String(status || '').toLowerCase();
  return ['completed', 'cancelled', 'upcoming'].includes(value) ? value : 'planned';
}

function renderSocietyFunctionsSection(selected) {
  const functions = Array.isArray(selected?.functions) ? selected.functions : [];
  const open = _societyFunctionExpandedId ? functions.find((item) => String(item.id) === String(_societyFunctionExpandedId)) : null;
  if (_societyFunctionExpandedId && !open) _societyFunctionExpandedId = null;
  return open ? renderSocietyFunctionDetail(functions, open) : renderSocietyFunctionList(functions);
}

function renderSocietyFunctionList(functions) {
  const needle = String(_societyFunctionSearch || '').trim().toLowerCase();
  const shown = functions.filter((item) => !needle || [item.function_name, item.function_date, fmtDate(item.function_date), item.status, item.notes]
    .some((value) => String(value || '').toLowerCase().includes(needle)));
  const cards = shown.map((item, index) => {
    const id = Number(item.id);
    const dm = societyFunctionDayMonth(item.function_date);
    const budget = Number(item.estimated_budget || 0);
    const spent = Number(item.total_expense || 0);
    const net = Number(item.net_amount || 0);
    const pct = budget > 0 ? Math.round(100 * spent / budget) : 0;
    const barTone = pct > 100 ? 'over' : pct > 85 ? 'warn' : '';
    return `
      <article class="scf-card">
        <button type="button" class="scf-card-head" onclick="openSocietyFunctionDetail(${id})" aria-label="Open ${escHtml(item.function_name)}">
          <span class="scf-date scf-tone${index % 3}"><b>${escHtml(dm.day)}</b><small>${escHtml(dm.month.toUpperCase())}</small></span>
          <span class="scf-card-name"><b>${escHtml(item.function_name)}</b><small>${escHtml(fmtDate(item.function_date))}<span class="scf-status ${societyFunctionStatusClass(item.status)}">${escHtml(item.status || 'planned')}</span></small></span>
          ${item.image_path ? `<img class="scf-poster" src="${escHtml(item.image_path)}" alt="">` : ''}
        </button>
        <div class="scf-stats3">
          <span><small>Collected</small><strong class="in">${fmtCur(item.total_contribution || 0)}</strong></span>
          <span><small>Spent</small><strong class="out">${fmtCur(spent)}</strong></span>
          <span><small>Net</small><strong class="${net < 0 ? 'out' : 'in'}">${fmtCur(net)}</strong></span>
        </div>
        <div class="scf-budget"><span>Spent vs budget ${fmtCur(budget)}</span><b class="${pct > 100 ? 'out' : ''}">${budget > 0 ? `${pct}%` : '—'}</b></div>
        <div class="scf-bar ${barTone}"><i style="width:${Math.min(100, pct)}%"></i></div>
        <div class="scf-card-actions">
          <button class="btn btn-p btn-sm" onclick="openSocietyFunctionDetail(${id})">Open ›</button>
          <button class="btn btn-s btn-sm" onclick="showSocietyFunctionContributorDropdownModal(${id})">+ Contributor</button>
          <button class="btn btn-s btn-sm" onclick="showSocietyFunctionExpenseModal(${id})">+ Expense</button>
          <details class="scf-menu"><summary aria-label="More for ${escHtml(item.function_name)}">⋮</summary><div>${societyFunctionMenuHtml(id)}</div></details>
        </div>
      </article>`;
  }).join('');
  return `
    <div class="scf">
      <div class="scf-bar-top">
        <label class="scf-search"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" value="${escHtml(_societyFunctionSearch)}" oninput="setSocietyFunctionSearch(this.value)" placeholder="Search function, date or status" aria-label="Search functions"></label>
        <button class="btn btn-p btn-sm scf-hide-m" onclick="showSocietyFunctionModal()">+ Add function</button>
      </div>
      ${functions.length
        ? (shown.length ? `<div class="scf-grid">${cards}</div>` : '<div class="scf-empty">No function matches.</div>')
        : '<div class="scf-empty"><b>No functions yet</b><br>Plan a function to track contributions and expenses.<br><button class="btn btn-p btn-sm" style="margin-top:12px" onclick="showSocietyFunctionModal()">+ Add function</button></div>'}
      <small class="scf-foot">Tap a card or Open › to see the function page.</small>
      <button class="scf-fab" onclick="showSocietyFunctionModal()">+ Function</button>
    </div>`;
}

function renderSocietyFunctionDetail(functions, item) {
  const id = Number(item.id);
  const index = Math.max(0, functions.indexOf(item));
  const dm = societyFunctionDayMonth(item.function_date);
  const collected = Number(item.total_contribution || 0);
  const spent = Number(item.total_expense || 0);
  const net = Number(item.net_amount ?? (collected - spent));
  const budget = Number(item.estimated_budget || 0);
  const pct = budget > 0 ? spent / budget * 100 : 0;
  const over = spent - budget;
  const contributors = Array.isArray(item.contributors) ? item.contributors : [];
  const expenses = Array.isArray(item.expenses) ? item.expenses : [];
  const conCount = Number(item.contributor_count ?? contributors.length);
  const expCount = Number(item.expense_count ?? expenses.length);
  const society = _societyDetail?.society || {};

  const switcher = functions.map((fn, i) => {
    const on = String(fn.id) === String(item.id);
    return `<button type="button" aria-pressed="${on}" onclick="openSocietyFunctionDetail(${Number(fn.id)})"><span class="scf-tone${i % 3}">${escHtml(societyFunctionDayMonth(fn.function_date).short)}</span>${escHtml(fn.function_name)}</button>`;
  }).join('');

  const icon = (title, action, path, danger) => `<button type="button" class="${danger ? 'scf-danger' : ''}" title="${title}" aria-label="${title}" onclick="${action}"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg><span>${title}</span></button>`;
  const heroActions = [
    icon('Edit function', `showSocietyFunctionModal(${id})`, 'M4 20h4L19 9l-4-4L4 16z'),
    icon('Share on WhatsApp', `shareSocietyFunctionWhatsApp(${id})`, 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'),
    icon('Download PDF', `downloadSocietyFunctionPdf(${id})`, 'M12 4v11M7 10l5 5 5-5M5 20h14'),
    icon('Download Excel', `downloadSocietyFunctionExcel(${id})`, 'M4 4h16v16H4z M4 10h16M10 4v16'),
    icon('Delete function', `deleteSocietyFunction(${id})`, 'M4 7h16M6 7l1 13h10l1-13M9 7V4h6v3', true),
  ].join('');

  const tab = _societyFunctionTab;
  const tabs = [['con', 'Contributors', conCount], ['exp', 'Expenses', expCount], ['sum', 'Summary', null]]
    .map(([key, label, n]) => `<button role="tab" aria-selected="${tab === key}" onclick="setSocietyFunctionDetailTab('${key}')">${label}${n != null ? `<b>${n}</b>` : ''}</button>`).join('');
  const addLabel = tab === 'exp' ? '+ Expense' : '+ Contributor';
  const addAction = tab === 'exp' ? `showSocietyFunctionExpenseModal(${id})` : `showSocietyFunctionContributorDropdownModal(${id})`;

  const body = tab === 'sum'
    ? renderSocietyFunctionSummary(item, contributors, expenses)
    : renderSocietyFunctionEntries(item, tab === 'con' ? contributors : expenses, tab === 'con', tab === 'con' ? conCount : expCount);

  return `
    <div class="scf scf-detail">
      <div class="scf-switch">
        <button type="button" class="scf-back" onclick="closeSocietyFunctionDetail()">‹ Functions</button>
        ${switcher}
      </div>
      <section class="scf-hero">
        <div class="scf-hero-top">
          <span class="scf-date scf-tone${index % 3} big"><b>${escHtml(dm.day)}</b><small>${escHtml(dm.month.toUpperCase())}</small></span>
          <div class="scf-hero-name">
            <div><h2>${escHtml(item.function_name)}</h2><span class="scf-status ${societyFunctionStatusClass(item.status)}">${escHtml(String(item.status || 'planned').toUpperCase())}</span></div>
            <small>${escHtml([fmtDate(item.function_date), [society.name, society.location].filter(Boolean).join(', ')].filter(Boolean).join(' · '))}</small>
          </div>
          ${item.image_path ? `<button type="button" class="scf-hero-poster" onclick='showSocietyAttachmentViewer(${JSON.stringify(String(item.image_path))}, ${JSON.stringify(String(item.image_name || item.function_name || "Function image"))})'><img src="${escHtml(item.image_path)}" alt="Function poster"></button>` : ''}
          <div class="scf-hero-acts">${heroActions}</div>
          <details class="scf-menu scf-hero-more"><summary aria-label="Function options">⋮</summary><div>${societyFunctionMenuHtml(id)}</div></details>
        </div>
        ${item.notes ? `<p class="scf-hero-notes">${escHtml(item.notes)}</p>` : ''}
        <div class="scf-kpis">
          <div><small>Collected</small><strong class="in">${fmtCur(collected)}</strong><span>${conCount} contributor${conCount === 1 ? '' : 's'}</span></div>
          <div><small>Spent</small><strong class="out">${fmtCur(spent)}</strong><span>${expCount} expense${expCount === 1 ? '' : 's'}</span></div>
          <div><small>Net</small><strong class="${net < 0 ? 'out' : 'gold'}">${fmtCur(net)}</strong><span>${net > 0 ? 'surplus' : net < 0 ? 'shortfall' : 'balanced'}</span></div>
          <div><small>Avg gift</small><strong>${conCount ? fmtCur(collected / conCount) : '—'}</strong><span>per contributor</span></div>
          <div class="scf-kpi-budget"><small><span>Budget ${fmtCur(budget)}</span><b class="${pct > 100 ? 'out' : 'in'}">${budget > 0 ? `${Math.round(pct)}%` : '—'}</b></small>
            <i class="${pct > 100 ? 'over' : ''}"><em style="width:${Math.min(100, pct)}%"></em></i>
            <span>${budget > 0 ? (over > 0 ? `${fmtCur(over)} over budget` : `${fmtCur(-over)} left`) : 'No budget set'}</span></div>
        </div>
      </section>
      <section class="scf-panel">
        <div class="scf-tabs"><div role="tablist">${tabs}</div>${tab !== 'sum' ? `<button class="btn btn-p btn-sm scf-hide-m" onclick="${addAction}">${addLabel}</button>` : ''}</div>
        ${body}
      </section>
      ${tab !== 'sum' ? `<button class="scf-fab" onclick="${addAction}">${addLabel}</button>` : ''}
    </div>`;
}

function renderSocietyFunctionEntries(item, items, isCon, total) {
  const id = Number(item.id);
  const needle = String(_societyFunctionEntrySearch || '').trim().toLowerCase();
  const banks = [...new Set([...(Array.isArray(item.bank_accounts) ? item.bank_accounts : []), ...items.map((entry) => entry.bank_name).filter(Boolean)])];
  const modeOf = (entry) => String(entry.bank_name || '');
  const countFor = (mode) => items.filter((entry) => mode === 'all' || (mode === '__unset' ? !modeOf(entry) : modeOf(entry) === mode)).length;
  if (_societyFunctionMode !== 'all' && !countFor(_societyFunctionMode)) _societyFunctionMode = 'all';
  const modes = ['all', ...banks, ...(items.some((entry) => !modeOf(entry)) ? ['__unset'] : [])].filter((mode) => mode === 'all' || countFor(mode));
  const visible = items.filter((entry) => {
    const mode = _societyFunctionMode;
    if (mode !== 'all' && (mode === '__unset' ? modeOf(entry) : modeOf(entry) !== mode)) return false;
    if (!needle) return true;
    const fields = isCon
      ? [entry.member_name, entry.outside_name, entry.unit_label, entry.phone_number, entry.outside_phone, entry.notes, entry.bank_name]
      : [entry.title, entry.category, entry.notes, entry.bank_name];
    return fields.some((value) => String(value || '').toLowerCase().includes(needle));
  });
  const dateOf = (entry) => String((isCon ? entry.contributed_on : entry.expense_date) || '');
  const nameOf = (entry) => String((isCon ? (entry.member_name || entry.outside_name) : entry.title) || '');
  visible.sort(_societyFunctionSort === 'amt'
    ? (a, b) => Number(b.amount || 0) - Number(a.amount || 0)
    : _societyFunctionSort === 'az'
      ? (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' })
      : (a, b) => dateOf(b).localeCompare(dateOf(a)) || Number(b.id || 0) - Number(a.id || 0));
  const bankTone = (name) => {
    if (!name) return 'unset';
    const i = banks.indexOf(name);
    return `b${(i < 0 ? 0 : i) % 5}`;
  };
  const chips = modes.map((mode) => {
    const label = mode === 'all' ? 'All' : mode === '__unset' ? (isCon ? 'Not set' : 'Account not set') : mode;
    return `<button type="button" aria-pressed="${_societyFunctionMode === mode}" onclick='setSocietyFunctionMode(${escHtml(JSON.stringify(mode))})'>${escHtml(label)} <span>${countFor(mode)}</span></button>`;
  }).join('');
  const rows = visible.map((entry) => {
    const eid = Number(entry.id);
    const outside = isCon && entry.contributor_type === 'outside';
    const name = nameOf(entry) || '—';
    const unit = isCon && !outside ? String(entry.unit_label || '') : '';
    const tile = isCon ? (unit ? escHtml(unit.split(/[-\s]/)[0].slice(0, 3)) : escHtml(societyFunctionInitials(name))) : '₹';
    const phone = isCon ? (entry.phone_number || entry.outside_phone || '') : '';
    const sub = isCon
      ? (outside ? ['Outside person', phone].filter(Boolean).join(' · ') : [unit ? `House ${unit}` : '', phone].filter(Boolean).join(' · '))
      : [entry.category, entry.notes].filter(Boolean).join(' · ');
    const dm = societyFunctionDayMonth(dateOf(entry));
    const mode = entry.bank_name || 'Not set';
    const edit = isCon ? `showSocietyFunctionContributorDropdownModal(${id}, ${eid})` : `showSocietyFunctionExpenseModal(${id}, ${eid})`;
    const del = isCon ? `deleteSocietyFunctionContributor(${id}, ${eid})` : `deleteSocietyFunctionExpense(${id}, ${eid})`;
    const attachment = !isCon && entry.attachment_path ? ` <button type="button" class="society-attachment-link" onclick='event.stopPropagation();showSocietyAttachmentViewer(${JSON.stringify(String(entry.attachment_path))}, ${JSON.stringify(String(entry.attachment_name || entry.title || "Attachment"))})'>Bill</button>` : '';
    return `
      <div class="scf-row">
        <button type="button" class="scf-row-main" onclick="${edit}">
          <span class="scf-tile ${isCon ? (outside ? 'outside' : 'member') : 'expense'}">${tile}</span>
          <span class="scf-row-text"><b>${escHtml(name)}</b><small>${escHtml(sub || (isCon ? 'Member' : 'Expense'))}<span class="scf-m-only"> · ${escHtml(mode)} · ${escHtml(dm.short)}</span></small></span>
        </button>
        <span class="scf-hide-m"><span class="scf-pill ${bankTone(entry.bank_name)}">${escHtml(mode)}</span></span>
        <span class="scf-hide-m scf-row-date">${escHtml(dm.short)}${attachment}</span>
        <strong class="${isCon ? 'in' : 'out'}">${fmtCur(entry.amount || 0)}</strong>
        <span class="scf-row-acts scf-hide-m">
          <button type="button" title="Edit" aria-label="Edit ${escHtml(name)}" onclick="${edit}">✎</button>
          <button type="button" class="scf-danger" title="Delete" aria-label="Delete ${escHtml(name)}" onclick="${del}">🗑</button>
        </span>
      </div>`;
  }).join('');
  const sum = visible.reduce((acc, entry) => acc + Number(entry.amount || 0), 0);
  return `
    <div class="scf-filter">
      <label class="scf-search"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" value="${escHtml(_societyFunctionEntrySearch)}" oninput="setSocietyFunctionEntrySearch(this.value)" placeholder="${isCon ? 'Search name, house or phone' : 'Search expense'}" aria-label="Search"></label>
      <select class="scf-sort" aria-label="Sort" onchange="setSocietyFunctionSort(this.value)">
        <option value="date" ${_societyFunctionSort === 'date' ? 'selected' : ''}>Newest</option>
        <option value="amt" ${_societyFunctionSort === 'amt' ? 'selected' : ''}>Biggest</option>
        <option value="az" ${_societyFunctionSort === 'az' ? 'selected' : ''}>A–Z</option>
      </select>
      ${modes.length > 1 ? `<div class="scf-chips">${chips}</div>` : ''}
    </div>
    <div class="scf-row scf-row-head scf-hide-m"><span>${isCon ? 'CONTRIBUTOR' : 'EXPENSE'}</span><span>${isCon ? 'RECEIVED IN' : 'PAID FROM'}</span><span>DATE</span><span>AMOUNT</span><span></span></div>
    ${rows || `<div class="scf-empty flat">${items.length ? 'Nothing matches.' : (isCon ? 'No contributors yet.' : 'No expenses yet.')}</div>`}
    <div class="scf-list-foot"><span>Showing ${visible.length} of ${total}</span><strong>${fmtCur(sum)}</strong></div>`;
}

function renderSocietyFunctionSummary(item, contributors, expenses) {
  if (!contributors.length && !expenses.length) return '<div class="scf-empty flat">Charts appear once this function has contributors or expenses.</div>';
  const listedC = contributors.reduce((acc, entry) => acc + Number(entry.amount || 0), 0);
  const banks = [...new Set([...(Array.isArray(item.bank_accounts) ? item.bank_accounts : []), ...contributors.map((e) => e.bank_name), ...expenses.map((e) => e.bank_name)].filter(Boolean))];
  const keys = [...banks, ''];
  const colorVar = (key) => key ? `var(--scf-c${banks.indexOf(key) % 5})` : 'var(--scf-c5)';
  const label = (key) => key || 'Not set';
  const byMode = keys.map((key) => ({ key, v: contributors.filter((e) => (e.bank_name || '') === key).reduce((acc, e) => acc + Number(e.amount || 0), 0) })).filter((row) => row.v > 0);
  let cum = 0;
  const conic = byMode.map((row) => { const start = cum; cum += listedC ? row.v / listedC * 100 : 0; return `${colorVar(row.key)} ${start.toFixed(2)}% ${cum.toFixed(2)}%`; }).join(', ') || 'var(--scf-track) 0 100%';
  const donut = byMode.map((row) => `<div class="scf-legend"><i style="background:${colorVar(row.key)}"></i><span>${escHtml(label(row.key))}</span><em>${listedC ? Math.round(row.v / listedC * 100) : 0}%</em><strong>${fmtCur(row.v)}</strong></div>`).join('');
  const accts = keys.map((key) => ({
    key,
    i: contributors.filter((e) => (e.bank_name || '') === key).reduce((acc, e) => acc + Number(e.amount || 0), 0),
    o: expenses.filter((e) => (e.bank_name || '') === key).reduce((acc, e) => acc + Number(e.amount || 0), 0),
  })).filter((row) => row.i || row.o);
  const ioMax = Math.max(1, ...accts.map((row) => Math.max(row.i, row.o)));
  const io = accts.map((row) => `
    <div class="scf-io"><span>${escHtml(label(row.key))}</span>
      <span><i title="In ${escHtml(fmtCur(row.i))}"><em class="in" style="width:${row.i / ioMax * 100}%"></em></i><i title="Out ${escHtml(fmtCur(row.o))}"><em class="out" style="width:${row.o / ioMax * 100}%"></em></i></span>
      <strong class="${row.i - row.o < 0 ? 'out' : 'in'}">${fmtCur(row.i - row.o)}</strong></div>`).join('');
  const dayMap = {};
  contributors.forEach((e) => { const k = String(e.contributed_on || '').slice(0, 10); if (k) dayMap[k] = (dayMap[k] || 0) + Number(e.amount || 0); });
  const dayKeys = Object.keys(dayMap).sort().slice(-14);
  const dayMax = Math.max(1, ...dayKeys.map((k) => dayMap[k]));
  const peakKey = dayKeys.reduce((best, k) => (dayMap[k] > (dayMap[best] || 0) ? k : best), dayKeys[0]);
  const kf = (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)));
  const days = dayKeys.map((k) => `<span title="${escHtml(fmtDate(k))} · ${escHtml(fmtCur(dayMap[k]))}"><em>${kf(dayMap[k])}</em><i class="${k === peakKey ? 'peak' : ''}" style="height:${Math.max(4, dayMap[k] / dayMax * 64)}px"></i><small>${Number(k.slice(8))}</small></span>`).join('');
  const members = contributors.filter((e) => e.contributor_type !== 'outside');
  const outside = contributors.filter((e) => e.contributor_type === 'outside');
  const mv = members.reduce((acc, e) => acc + Number(e.amount || 0), 0);
  const ov = outside.reduce((acc, e) => acc + Number(e.amount || 0), 0);
  const memberUnits = new Set(members.map((e) => e.member_id).filter(Boolean)).size;
  const totalUnits = Number(_societyDetail?.totals?.member_count || (_societyDetail?.members || []).length || 0);
  const top = [...contributors].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)).slice(0, 5);
  const big = [...expenses].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0)).slice(0, 5);
  const topMax = Number(top[0]?.amount || 1);
  const bigMax = Number(big[0]?.amount || 1);
  const rank = (rows, max, cls, nameFn) => rows.map((e) => `<div class="scf-rank"><span><span>${escHtml(nameFn(e))}</span><strong class="${cls}">${fmtCur(e.amount || 0)}</strong></span><i><em class="${cls}" style="width:${Number(e.amount || 0) / max * 100}%"></em></i></div>`).join('') || '<small>None yet</small>';
  return `
    <div class="scf-sum">
      <div class="scf-sc"><div class="scf-st">Collected by account<strong class="in">${fmtCur(listedC)}</strong></div>
        <div class="scf-donut-wrap"><span class="scf-donut" style="background:conic-gradient(${conic})"><span><b>${contributors.length}</b><small>entries</small></span></span><div>${donut || '<small>No contributions yet</small>'}</div></div></div>
      <div class="scf-sc"><div class="scf-st">In vs out by account<span class="scf-key"><i class="in"></i>in <i class="out"></i>out</span></div>${io}<small>Right column is net per account.</small></div>
      <div class="scf-sc"><div class="scf-st">Collection by day<small>${peakKey ? `peak ${escHtml(societyFunctionDayMonth(peakKey).short)}` : ''}</small></div>
        ${dayKeys.length ? `<div class="scf-days">${days}</div>` : '<small>No dated contributions yet</small>'}</div>
      <div class="scf-sc"><div class="scf-st">Who gave</div>
        <div class="scf-split"><i style="width:${mv + ov ? mv / (mv + ov) * 100 : 0}%"></i></div>
        <div class="scf-who"><span class="in"><small>Members · ${members.length}</small><strong>${fmtCur(mv)}</strong></span><span class="gold"><small>Outside · ${outside.length}</small><strong>${fmtCur(ov)}</strong></span></div>
        <small>${memberUnits}${totalUnits ? ` of ${totalUnits}` : ''} houses gave</small></div>
      <div class="scf-sc"><div class="scf-st">Top contributors</div>${rank(top, topMax, 'in', (e) => [e.member_name || e.outside_name, e.contributor_type === 'outside' ? '' : e.unit_label].filter(Boolean).join(' · '))}</div>
      <div class="scf-sc"><div class="scf-st">Biggest expenses</div>${rank(big, bigMax, 'out', (e) => e.title || 'Expense')}</div>
    </div>`;
}

function setSocietyRange(value) {
  _societyRange = String(value || 'month') === 'all' ? 'all' : 'month';
  renderSocietiesPage();
}

function getSelectedSocietySummary() {
  return _societiesList.find((item) => String(item.id) === String(_selectedSocietyId)) || null;
}

async function loadSocieties() {
  _societiesLoading = true;
  renderSocietiesPage();
  const listRes = await api('/api/societies');
  _societiesList = Array.isArray(listRes?.societies) ? listRes.societies : [];
  if (!_selectedSocietyId && _societiesList.length) _selectedSocietyId = _societiesList[0].id;
  if (_selectedSocietyId && !_societiesList.some((item) => String(item.id) === String(_selectedSocietyId))) {
    _selectedSocietyId = _societiesList[0]?.id || null;
  }
  if (_selectedSocietyId) {
    const detailRes = await api(`/api/societies/${Number(_selectedSocietyId)}?month=${encodeURIComponent(_societyMonth)}`);
    if (detailRes?.error) {
      _societyDetail = null;
      toast(detailRes.error || 'Could not load society details.', 'error');
    } else {
      _societyDetail = detailRes;
      _societyMonth = detailRes.selected_month || _societyMonth;
    }
  } else {
    _societyDetail = null;
  }
  _societiesLoading = false;
  refreshApprovalBadges(true);
  renderSocietiesPage();
}

async function openSociety(id) {
  _selectedSocietyId = id;
  await loadSocieties();
}

let societyOverviewMode = 'paid';

function societyAvatar(member) {
  const initials = (member.member_name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return `<span class="sc-avatar">${escHtml(initials)}</span>`;
}

function filterSocietyExpenseRows(value) {
  const needle = value.trim().toLowerCase();
  const table = document.querySelector('.sc-expenses-tab table');
  if (!table) return;
  let total = 0;
  for (const row of table.querySelectorAll('tbody tr[data-amount]')) {
    row.hidden = !row.textContent.toLowerCase().includes(needle);
    if (!row.hidden) total += Math.round(Number(row.dataset.amount) * 100);
  }
  const cells = table.tFoot.rows[0].cells;
  cells[0].textContent = needle ? 'Matching expenses' : _societyRange === 'all' ? 'Total till today' : 'Total this month';
  cells[1].textContent = fmtCur(total / 100);
}

document.addEventListener('click', event => {
  document.querySelectorAll('.sc-tools[open]').forEach(menu => {
    if (!menu.contains(event.target)) menu.open = false;
  });
});

function renderSocietiesPage() {
  const main = document.getElementById('main');
  if (!main) return;
  const sortSocietyMembersForDisplay = (members = []) => {
    const parseUnitValue = (value) => {
      const text = String(value || '').trim();
      const parts = text.match(/\d+/g);
      return parts ? parts.map(Number) : [];
    };
    return [...members].sort((a, b) => {
      const typeA = String(a?.property_type || '').toLowerCase() === 'shop' ? 1 : 0;
      const typeB = String(b?.property_type || '').toLowerCase() === 'shop' ? 1 : 0;
      if (typeA !== typeB) return typeA - typeB;
      const aParts = parseUnitValue(a?.unit_label);
      const bParts = parseUnitValue(b?.unit_label);
      const maxLen = Math.max(aParts.length, bParts.length);
      for (let i = 0; i < maxLen; i += 1) {
        const aVal = aParts[i];
        const bVal = bParts[i];
        if (Number.isFinite(aVal) && Number.isFinite(bVal) && aVal !== bVal) return aVal - bVal;
        if (Number.isFinite(aVal) !== Number.isFinite(bVal)) return Number.isFinite(aVal) ? -1 : 1;
      }
      const unitCompare = String(a?.unit_label || '').localeCompare(String(b?.unit_label || ''), undefined, { numeric: true, sensitivity: 'base' });
      if (unitCompare) return unitCompare;
      return String(a?.member_name || '').localeCompare(String(b?.member_name || ''), undefined, { sensitivity: 'base' });
    });
  };
  const selected = _societyDetail;
  const societyOptions = _societiesList.length
    ? _societiesList.map((item) => `<option value="${Number(item.id)}" ${String(item.id) === String(_selectedSocietyId) ? 'selected' : ''}>${escHtml(item.name || 'Society')}${item.location ? ` - ${escHtml(item.location)}` : ''}</option>`).join('')
    : '<option value="">No societies yet</option>';

  const detailBlock = selected ? (() => {
    const isAllTime = _societyRange === 'all';
    const monthLabel = societyMonthLabel(_societyMonth);
    const periodLabel = isAllTime ? 'All Time' : monthLabel;
    const allMembers = Array.isArray(selected.members) ? selected.members : [];
    const visibleMembers = sortSocietyMembersForDisplay(allMembers.filter((member) => _societyShowInactiveMembers || societyMemberShouldShow(member, isAllTime)));
    const visibleMemberIds = new Set(visibleMembers.map((member) => String(member.id)));
    const searchNeedle = _societyMemberSearch.trim().toLowerCase();
    const filteredMembers = visibleMembers.filter((member) => {
      const status = String(isAllTime
        ? ((Number(member.total_contributed || 0) > 0) ? 'paid' : 'pending')
        : (member.selected_month_status || '')).toLowerCase();
      const requestStatus = String(member.selected_month_request_status || '').toLowerCase();
      const effectiveStatus = requestStatus === 'pending' ? 'approval_pending' : status;
      if (_societyMemberFilter === 'paid' && effectiveStatus !== 'paid') return false;
      if (_societyMemberFilter === 'pending' && !['pending', 'approval_pending'].includes(effectiveStatus)) return false;
      if (_societyMemberFilter === 'not_set' && status !== 'not_set') return false;
      if (!searchNeedle) return true;
      return [
        member.member_name,
        member.unit_label,
        member.phone_number,
      ].some((value) => String(value || '').toLowerCase().includes(searchNeedle));
    });

    const paidMembers = isAllTime
      ? visibleMembers.filter((member) => Number(member.total_contributed || 0) > 0)
      : (selected.payment_status?.paid_members || []).filter((member) => visibleMemberIds.has(String(member.id)));
    const pendingMembers = isAllTime
      ? visibleMembers.filter((member) => Number(member.total_contributed || 0) <= 0)
      : (selected.payment_status?.pending_members || []).filter(member => visibleMemberIds.has(String(member.id)) && Number(member.selected_month_pending) > 0);
    const paymentRequests = Array.isArray(selected.payment_requests) ? selected.payment_requests : [];
    const pendingPaymentRequests = Array.isArray(selected.pending_payment_requests) ? selected.pending_payment_requests : [];
    const requestSearchNeedle = _societyRequestSearch.trim().toLowerCase();
    const sortedPaymentRequests = [...paymentRequests].sort((a, b) => {
      const timeA = new Date(a?.requested_at || a?.reviewed_at || a?.created_at || a?.requested_paid_on || 0).getTime();
      const timeB = new Date(b?.requested_at || b?.reviewed_at || b?.created_at || b?.requested_paid_on || 0).getTime();
      if (timeA !== timeB) return timeB - timeA;
      return Number(b?.id || 0) - Number(a?.id || 0);
    });
    const filteredPaymentRequests = sortedPaymentRequests.filter((request) => {
      const status = String(request?.status || '').toLowerCase() || 'pending';
      if (_societyRequestFilter !== 'all' && status !== _societyRequestFilter) return false;
      if (!requestSearchNeedle) return true;
      const member = allMembers.find((item) => String(item.id) === String(request.member_id)) || {};
      return [
        member.member_name,
        member.unit_label,
        request.month_key,
        societyMonthLabel(request.month_key || ''),
        request.member_note,
        request.review_note,
      ].some((value) => String(value || '').toLowerCase().includes(requestSearchNeedle));
    });
    const dueTotal = Number(isAllTime
      ? ((selected.month_summary || []).reduce((sum, row) => Math.round((sum + Number(row.due_total || 0)) * 100) / 100, 0))
      : (selected.payment_status?.due_total || 0));
    const collectedTotal = Number(isAllTime ? (selected.totals?.overall_collected || 0) : (selected.totals?.selected_month_collected || 0));
    const spentTotal = Number(isAllTime ? (selected.totals?.overall_spent || 0) : (selected.totals?.selected_month_spent || 0));
    const balanceTotal = Number(isAllTime ? (selected.totals?.overall_balance || 0) : (selected.totals?.selected_month_balance || 0));
    const overallBalanceTotal = Number(selected.totals?.overall_balance || 0);
    const scopeExpenses = isAllTime ? (selected.expenses || []) : (selected.month_expenses || []);
    const scopeExpenseRows = scopeExpenses.filter((entry) => normalizeSocietyEntryTypeClient(entry?.entry_type || 'expense') === 'expense');
    const showMapPermission = selected.society?.show_map_in_portal !== false;
    if (!showMapPermission && _societyMembersView === 'map') _societyMembersView = 'list';
    const tabsHtml = [
      ['overview','Overview'], ['members','Members'], ['matrix','Matrix'],
      ['requests','Requests', pendingPaymentRequests.length], ['elections','Elections',selected.elections?.length],
      ['functions','Functions',selected.functions?.length], ['expenses','Expenses'], ['balances','Balances'], ['report','Report'],
    ].map(([key, label, count]) => `<button aria-pressed="${_societyTab === key}" onclick="setSocietyTab('${key}')">${label}${count ? `<b>${count}</b>` : ''}</button>`).join('');
    const tools = [
      ['Edit society', `showSocietyModal(${Number(selected.society.id)})`, 'M13 5H4v15h15v-9 M9 15l1-4L19 2l3 3-9 9z'],
      ['Refresh', 'loadSocieties()', 'M20 10a8 8 0 1 0 0 5 M20 4v6h-6'],
      ['Add member', 'showSocietyMemberModal()', 'M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 20v-2a6 5 0 0 1 12 0v2 M16 9h6m-3-3v6'],
      ['Add expense', 'showSocietyExpenseModal()', 'M14 20H4V4h14v7 M8 8h6m-6 4h4 M16 17h6m-3-3v6'],
      ['Month PDF', 'downloadSocietyMonthPdf()', 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18M8 15h2m4 0h2'],
      ['Mobile month PDF', 'downloadSocietyMobileMonthPdf()', 'M6 2h12v20H6z M6 7h12 M9 11h1m4 0h1m-6 3h1m4 0h1 M11 19h2'],
      ...(showMapPermission ? [['Map PDF', 'printSocietyDesktopMapPdf()', 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3z M9 3v15m6-12v15'],
      ['Mobile map PDF', 'printSocietyMobileMapPdf()', 'M5 2h14v20H5z M12 15s-4-4-4-6a4 4 0 1 1 8 0c0 2-4 6-4 6z M12 9h.01 M11 19h2']] : []),
      ['Members PDF', "downloadSocietyMembersPdf('all')", 'M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 21v-2a7 5 0 0 1 14 0v2 M16 3a4 4 0 0 1 0 8m2 4q4 1 4 6'],
      ['Paid PDF', "downloadSocietyMembersPdf('paid')", 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7 12l3 3 7-7'],
      ['Unpaid PDF', "downloadSocietyMembersPdf('unpaid')", 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2'],
      ['Matrix PDF', 'downloadSocietyMatrixPdf()', 'M3 3h18v18H3z M3 9h18M3 15h18M9 3v18m6-18v18'],
      ['Expenses PDF', 'downloadSocietyExpensesPdf()', 'M4 3h16v18l-4-2-4 2-4-2-4 2z M8 8h8m-8 4h5'],
      ['Report PDF', 'downloadSocietyReportPdf()', 'M3 3v18h18 M8 16v-5m5 5V5m5 11V8'],
      ['Custom PDF', 'showSocietyCustomPdfModal()', 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10 M7 4h4v4H7z M13 10h4v4h-4z M7 16h4v4H7z'],
    ].map(([label, action, path]) => `<button onclick="this.closest('details').open=false;${action}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>${label}</button>`).join('');
    const count = visibleMembers.length;
    const percent = count ? Math.round(100 * paidMembers.length / count) : 0;
    const pendingView = societyOverviewMode === 'pending';
    const roster = sortSocietyMembersForDisplay(pendingView ? pendingMembers : paidMembers);
    const maxFlow = Math.max(1, collectedTotal, spentTotal);
    const overviewSection = () => `
      <div class="sc-overview">
        <section>
          <div class="sc-line">
            <div><h2>Who paid · ${escHtml(periodLabel)}</h2>
              <small>${paidMembers.length} paid · ${pendingMembers.length} pending${isAllTime ? '' : ' · tap a member to record payment'}</small>
            </div>
            <div class="sc-toggle">
              <button aria-pressed="${!pendingView}" onclick="societyOverviewMode='paid';renderSocietiesPage()">Paid · ${paidMembers.length}</button>
              <button aria-pressed="${pendingView}" onclick="societyOverviewMode='pending';renderSocietiesPage()">Pending · ${pendingMembers.length}</button>
            </div>
          </div>
          <div class="sc-people">${roster.map(member => {
            const amount = isAllTime ? member.total_contributed : pendingView ? member.selected_month_pending : member.selected_month_amount;
            return `<button class="sc-person" ${isAllTime ? 'disabled' : `onclick="showSocietyContributionModal(${Number(member.id)})"`}>
              ${societyAvatar(member)}<span>${escHtml(member.member_name)}<small>Unit ${escHtml(member.unit_label || '—')}</small></span>
              <strong class="${pendingView ? 'sc-red' : ''}">${fmtCur(amount || 0)}</strong>
            </button>`;
          }).join('') || `<small>No ${pendingView ? 'pending' : 'paid'} members for this period.</small>`}</div>
        </section>
        <aside>
          <h2>${isAllTime ? 'All time' : 'This month'}</h2>
          <div class="sc-progress">
            <div class="sc-ring" style="--paid:${percent}%"><div><b>${percent}%</b><small>members paid</small></div></div>
            <div>${paidMembers.length} of ${count} units paid<br><span class="sc-red">${pendingMembers.length} pending</span><br>${Math.max(0,count-paidMembers.length-pendingMembers.length)} with nothing due</div>
          </div>
          ${[['Collected', collectedTotal], ['Spent', spentTotal]].map(([label,amount], i) => `
            <div class="sc-line"><small>${label}</small><strong class="${i ? 'sc-red' : ''}">${fmtCur(amount)}</strong></div>
            <div class="sc-track"><i style="width:${Math.max(0,amount/maxFlow*100)}%;background:${i ? '#c54432' : '#1b5e3f'}"></i></div>`).join('')}
          <div class="sc-line"><b>${balanceTotal >= 0 ? 'Surplus' : 'Deficit'}</b><strong class="${balanceTotal < 0 ? 'sc-red' : ''}">${fmtCur(balanceTotal)}</strong></div>
          ${!isAllTime ? '<button class="btn btn-p" style="width:100%;margin-top:14px" onclick="societyReminderDialog()">WhatsApp reminders</button>' : ''}
        </aside>
      </div>`;
    const membersSection = () => `
      <div class="card" style="padding:0;overflow:hidden">
        <div class="sc-toolbar">
          <input class="fi" value="${escHtml(_societyMemberSearch)}" oninput="setSocietyMemberSearch(this.value)" placeholder="Name, unit or phone">
          <div class="sc-toggle">${[['all','All'],['paid','Paid'],['pending','Pending'],['not_set','No due']].map(([key,label]) => `<button aria-pressed="${_societyMemberFilter === key}" onclick="setSocietyMemberFilter('${key}')">${label}</button>`).join('')}</div>
          <label class="fi" style="display:flex;align-items:center;gap:8px;max-width:180px;padding:0 12px;cursor:pointer">
            <input type="checkbox" ${_societyShowInactiveMembers ? 'checked' : ''} onchange="setSocietyShowInactiveMembers(this.checked)">
            <span>Show inactive</span>
          </label>
          ${showMapPermission ? `<button class="btn btn-s btn-sm" onclick="setSocietyMembersView('map')">Map</button>` : ''}
          <button class="btn btn-s btn-sm" onclick="showSocietyExcelImportModal()">Import Excel</button>
          <button class="btn btn-p btn-sm" onclick="showSocietyMemberModal()">+ Add member</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Unit</th><th>Phone</th><th style="text-align:right">${isAllTime ? 'Total Paid' : `${escHtml(monthLabel)} Paid`}</th><th style="text-align:right">${isAllTime ? 'Monthly Due' : 'Dues'}</th><th>Status</th><th style="text-align:right">Actions</th></tr></thead>
            <tbody>
              ${filteredMembers.length ? filteredMembers.map((member) => {
                const status = String(member.selected_month_status || '');
                const requestStatus = String(member.selected_month_request_status || '').toLowerCase();
                const paid = Number(isAllTime ? (member.total_contributed || 0) : (member.selected_month_amount || 0));
                const due = Number(member.selected_month_due || 0);
                const pending = Number(member.selected_month_pending || 0);
                const isInactive = member.is_active === false;
                const statusChip = isInactive && paid <= 0
                  ? `<span class="badge" style="background:#f2f3f5;color:#69707d">Inactive</span>`
                  : isAllTime
                  ? (paid > 0
                    ? `<span class="badge" style="background:#e6f8ee;color:#18784a">&#10003; Paid</span>`
                    : `<span class="badge" style="background:#fff1ee;color:#d64735">&#8987; Unpaid</span>`)
                  : requestStatus === 'pending'
                  ? `<span class="badge" style="background:#fff6db;color:#b87807">&#9711; Approval Pending</span>`
                  : requestStatus === 'rejected'
                  ? `<span class="badge" style="background:#fff1ee;color:#d64735">&#10005; Rejected</span>`
                  : status === 'paid'
                  ? `<span class="badge" style="background:#e6f8ee;color:#18784a">&#10003; Paid</span>`
                  : status === 'pending'
                  ? `<span class="badge" style="background:#fff1ee;color:#d64735">&#8987; Unpaid</span>`
                  : `<span class="badge" style="background:var(--bg2);color:var(--t3)">No Due</span>`;
                return `
                  <tr>
                    <td><div class="sc-title">${societyAvatar(member)}${escHtml(societyMemberDisplayLabel(member))}</div></td>
                    <td>${escHtml(member.unit_label || '-')}<small>${member.property_type === 'shop' ? 'Shop' : 'Home'}</small></td>
                    <td>${escHtml(societyMemberPhoneDisplay(member))}</td>
                    <td data-label="${isAllTime ? 'Total paid' : 'Paid'}" style="text-align:right;font-weight:800;color:${paid > 0 ? 'var(--green)' : 'var(--t2)'}">${fmtCur(paid)}</td>
                    <td data-label="${isAllTime ? 'Monthly due' : 'Dues'}" style="text-align:right;font-weight:800;color:${isAllTime ? 'var(--t1)' : (pending > 0 ? 'var(--red)' : 'var(--t1)')}">${fmtCur(due)}</td>
                    <td>${statusChip}</td>
                    <td><div class="sc-member-actions">
                      ${societyMemberPhoneList(member)[0] ? `<button class="trip-icon-btn" title="Open Society Portal" aria-label="Open Society Portal" onclick='openSocietyPortalForPhone(${JSON.stringify(String(societyMemberPhoneList(member)[0] || ''))})'>
                        <svg class="tenant-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M14 3h7v7"></path>
                          <path d="M10 14 21 3"></path>
                          <path d="M21 14v4a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h4"></path>
                        </svg>
                      </button>` : ''}
                      <button class="btn btn-s btn-sm" onclick="showSocietyContributionModal(${Number(member.id)})">+ Pay</button>
                      <button class="trip-icon-btn" title="Download Member PDF" aria-label="Download Member PDF" onclick="downloadSocietyMemberPdf(${Number(member.id)})"><span class="trip-icon-btn-glyph" style="font-size:11px">PDF</span></button>
                      <button class="trip-icon-btn" title="Edit Member" aria-label="Edit Member" onclick="showSocietyMemberModal(${Number(member.id)})"><span class="trip-icon-btn-glyph">&#9998;</span></button>
                      <button class="trip-icon-btn danger" title="Delete Member" aria-label="Delete Member" onclick="deleteSocietyMember(${Number(member.id)})"><span class="trip-icon-btn-glyph">&#128465;</span></button></div>
                    </td>
                  </tr>`;
              }).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--t3)">No members match this filter.</td></tr>'}
            </tbody>
            <tfoot>
              <tr style="background:#edf8f1">
                <td colspan="3" style="font-weight:900;color:var(--t1)">Total</td>
                <td style="text-align:right;font-weight:900;color:var(--green)">${fmtCur(collectedTotal)}</td>
                <td style="text-align:right;font-weight:900;color:var(--t1)">${fmtCur(dueTotal)}</td>
                <td colspan="2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;

    const matrixSection = () => `
      <div class="card" style="padding:0;overflow:hidden">
        <div class="society-matrix-toolbar">
          <div class="society-matrix-toolbar-copy">
            <div class="society-matrix-title">Payment matrix</div>
            <div class="society-matrix-subtitle">Every member · every month</div>
          </div>
          <div class="society-matrix-filters">
            <label class="society-matrix-filter">
              <span class="society-matrix-filter-label">Members</span>
              <select class="fi society-matrix-select" onchange="setSocietyMemberFilter(this.value)">
                <option value="all" ${_societyMemberFilter === 'all' ? 'selected' : ''}>All Members</option>
                <option value="paid" ${_societyMemberFilter === 'paid' ? 'selected' : ''}>Paid</option>
                <option value="pending" ${_societyMemberFilter === 'pending' ? 'selected' : ''}>Pending</option>
                <option value="not_set" ${_societyMemberFilter === 'not_set' ? 'selected' : ''}>No due set</option>
              </select>
            </label>
            <label class="society-matrix-toggle">
              <input type="checkbox" ${_societyShowInactiveMembers ? 'checked' : ''} onchange="setSocietyShowInactiveMembers(this.checked)">
              <span class="society-matrix-toggle-copy">
                <strong>Show inactive</strong>
                <small>Include archived members in matrix</small>
              </span>
            </label>
          </div>
        </div>
        <div class="table-wrap" style="max-height:72vh;overflow:auto">
          <table>
            <thead>
              <tr>
                <th style="position:sticky;left:0;top:0;z-index:6;background:#edf8f1;min-width:220px">Total</th>
                ${(selected.matrix_months || []).map((monthKey) => {
                  const monthTotal = filteredMembers.reduce((sum, member) => Math.round((sum + Number((member.contributions_by_month || {})[monthKey] || 0)) * 100) / 100, 0);
                  return `<th style="position:sticky;top:0;z-index:4;text-align:right;background:#edf8f1;font-weight:900;color:var(--green);white-space:nowrap">${fmtCur(monthTotal)}</th>`;
                }).join('')}
                <th style="position:sticky;top:0;z-index:4;text-align:right;background:#edf8f1;font-weight:900;color:var(--green);white-space:nowrap">${fmtCur(filteredMembers.reduce((sum, member) => Math.round((sum + Number(member.total_contributed || 0)) * 100) / 100, 0))}</th>
              </tr>
              <tr>
                <th style="position:sticky;left:0;top:39px;z-index:6;background:#eef9f4;min-width:220px">Member</th>
                ${(selected.matrix_months || []).map((monthKey) => `<th style="position:sticky;top:39px;z-index:4;text-align:right;background:#eef9f4;white-space:nowrap">${escHtml(societyMonthLabel(monthKey))}</th>`).join('')}
                <th style="position:sticky;top:39px;z-index:4;text-align:right;background:#eef9f4;white-space:nowrap">Total</th>
              </tr>
            </thead>
            <tbody>
              ${filteredMembers.length ? filteredMembers.map((member) => `
                <tr>
                  <td style="position:sticky;left:0;z-index:3;background:#fff;min-width:220px">
                    <div style="font-weight:800;color:var(--t1);line-height:1.2">${escHtml(societyMemberDisplayLabel(member))}</div>
                    <div style="font-size:12px;color:var(--t3);margin-top:3px">${escHtml(member.unit_label || '-')}</div>
                  </td>
                  ${(selected.matrix_months || []).map((monthKey) => {
                    const value = Number((member.contributions_by_month || {})[monthKey] || 0);
                    return `<td style="text-align:right"><button class="sc-cell ${value>0?'paid':''}" aria-label="${escHtml(member.member_name)} ${monthKey}" onclick="showSocietyContributionModal(${Number(member.id)}, '${monthKey}')">${value > 0 ? fmtCur(value) : '+'}</button></td>`;
                  }).join('')}
                  <td style="text-align:right;font-weight:900;color:var(--green)">${fmtCur(member.total_contributed || 0)}</td>
                </tr>`).join('') : '<tr><td colspan="99" style="text-align:center;color:var(--t3)">No members to show in matrix.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    const expensesSection = () => renderSocietyExpensesSection(selected);
    const balancesSection = () => renderSocietyBalancesSection(selected);
    const reportSection = () => renderSocietyReportSection(selected);

    const requestsSection = () => `
      <div class="card" style="padding:0;overflow:hidden">
        <div class="sc-toolbar">
          <div class="sc-toggle">${['all','pending','approved','rejected'].map(key => `<button aria-pressed="${_societyRequestFilter === key}" onclick="setSocietyRequestFilter('${key}')">${key[0].toUpperCase()+key.slice(1)} ${key === 'all' ? paymentRequests.length : paymentRequests.filter(r => r.status === key).length}</button>`).join('')}</div>
          <input class="fi" style="max-width:320px" value="${escHtml(_societyRequestSearch)}" oninput="setSocietyRequestSearch(this.value)" placeholder="Search member, unit, month or note...">
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Month</th><th>Amount</th><th>Notes and proof</th><th>Status</th></tr></thead>
            <tbody>
              ${filteredPaymentRequests.length ? filteredPaymentRequests.map((request) => {
                const member = allMembers.find((item) => String(item.id) === String(request.member_id)) || {};
                const status = String(request.status || '').toLowerCase();
                const statusChip = status === 'approved'
                  ? `<span class="badge" style="background:#e6f8ee;color:#18784a">&#10003; Approved</span>`
                  : status === 'rejected'
                  ? `<span class="badge" style="background:#fff1ee;color:#d64735">&#10005; Rejected</span>`
                  : `<span class="badge" style="background:#fff6db;color:#b87807">&#9711; Pending</span>`;
                const requestedOn = request.requested_at || request.created_at || null;
                return `
                  <tr>
                    <td><div class="sc-title">${societyAvatar(member)}
                      <div>${escHtml(societyMemberDisplayLabel(member))}<small>${escHtml(member.unit_label || '-')} · ${escHtml(societyMemberPhoneDisplay(member))}</small></div>
                    </div></td>
                    <td>${escHtml(societyMonthLabel(request.month_key || ''))}
                      <small>Paid ${request.requested_paid_on ? escHtml(fmtDate(request.requested_paid_on)) : '-'}</small>
                      ${requestedOn ? `<small>Requested ${escHtml(fmtDate(requestedOn))}</small>` : ''}</td>
                    <td style="text-align:right"><strong>${fmtCur(request.requested_amount || 0)}</strong></td>
                    <td style="max-width:280px">
                      <div style="font-size:13px;color:var(--t2)">${escHtml(request.member_note || '—')}</div>
                      ${request.review_note ? `<div style="font-size:12px;color:var(--t3);margin-top:4px">Review: ${escHtml(request.review_note)}</div>` : ''}
                      ${request.has_payment_screenshot
                      ? `<a class="society-attachment-link" href="/api/societies/payment-requests/${Number(request.id)}/screenshot" target="_blank" rel="noopener">View screenshot</a>`
                      : `<span style="font-size:12px;color:var(--t3)">No screenshot</span>`}</td>
                    <td style="white-space:nowrap">${statusChip}
                      ${status === 'pending'
                        ? `
                          <button class="trip-icon-btn" title="Approve Request" aria-label="Approve Request" onclick="reviewSocietyPaymentRequest(${Number(request.id)}, 'approved')"><span class="trip-icon-btn-glyph">&#10003;</span></button>
                          <button class="trip-icon-btn danger" title="Reject Request" aria-label="Reject Request" onclick="reviewSocietyPaymentRequest(${Number(request.id)}, 'rejected')"><span class="trip-icon-btn-glyph">&#10005;</span></button>
                        `
                        : ''}
                    </td>
                  </tr>`;
              }).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--t3)">No member payment requests match the current filters.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>`;

    const electionsSection = () => `
      <div class="card" style="padding:0;overflow:hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:20px 22px;border-bottom:1px solid var(--border-l)">
          <div>
            <div style="font-size:16px;font-weight:900;color:var(--t1)">Secretary Elections</div>
            <div style="font-size:12px;color:var(--t3);margin-top:4px">Add candidates, set voting dates, and track anonymous votes.</div>
          </div>
          <button class="btn btn-p btn-sm" onclick="showSocietyElectionModal()">+ Election</button>
        </div>
        <div style="padding:18px 20px">
          ${(Array.isArray(selected.elections) && selected.elections.length) ? selected.elections.map((election) => {
            const runtime = String(election.runtime_status || 'draft').toLowerCase();
            const statusLabel = runtime === 'open' ? 'Open' : (runtime === 'closed' ? 'Closed' : 'Scheduled');
            const visibilityLabel = election.show_in_portal === false ? 'Hidden in portal' : 'Visible in portal';
            const candidateRows = (election.candidates || []).map((candidate) => `
              <div style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--border-l)">
                <div>
                  <div style="font-weight:800;color:var(--t1)">${escHtml(candidate.candidate_name || 'Candidate')}</div>
                  <div style="font-size:12px;color:var(--t3)">${escHtml(candidate.candidate_unit_label || '-')}</div>
                </div>
                <div style="font-weight:900;color:var(--green)">${Number(candidate.vote_count || 0)}</div>
              </div>`).join('');
            const voterRows = (election.voters || []).map((voter) => `
              <div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px dashed var(--border-l)">
                <div style="font-weight:700;color:var(--t1)">${escHtml(voter.voter_member_name || 'Voter')}</div>
                <div style="font-size:12px;color:var(--t3)">${escHtml(voter.voter_unit_label || '-')}</div>
              </div>`).join('');
            return `
              <div class="card" style="padding:18px 20px;margin-bottom:14px">
                <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
                  <div>
                    <div style="font-size:18px;font-weight:900;color:var(--t1)">${escHtml(election.title || 'Election')}</div>
                    <div style="font-size:12px;color:var(--t3);margin-top:4px">${escHtml(election.description || '')}</div>
                    <div style="font-size:12px;color:var(--t3);margin-top:6px">Open: ${escHtml(election.opens_on ? fmtDate(election.opens_on) : '-')} · Close: ${escHtml(election.closes_on ? fmtDate(election.closes_on) : '-')}</div>
                  </div>
                  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                    <span class="badge" style="background:${runtime === 'open' ? '#e6f8ee' : runtime === 'closed' ? '#fff1ee' : '#fff6db'};color:${runtime === 'open' ? '#17784a' : runtime === 'closed' ? '#d64735' : '#b87807'}">${escHtml(statusLabel)}</span>
                    <span class="badge" style="background:${election.show_in_portal === false ? '#fff1ee' : '#edf8f1'};color:${election.show_in_portal === false ? '#d64735' : '#17784a'}">${escHtml(visibilityLabel)}</span>
                    <button class="btn btn-s btn-sm" onclick="showSocietyElectionModal(${Number(election.id)})">Edit</button>
                    <button class="btn btn-s btn-sm" onclick="deleteSocietyElection(${Number(election.id)})">Delete</button>
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:16px">
                  <div class="card" style="padding:12px 14px">
                    <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:800">Votes</div>
                    <div style="font-size:22px;font-weight:900;color:var(--green);margin-top:4px">${Number(election.total_votes || 0)}</div>
                  </div>
                  <div class="card" style="padding:12px 14px">
                    <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:800">Candidates</div>
                    <div style="font-size:22px;font-weight:900;color:var(--t1);margin-top:4px">${Number(election.candidate_count || 0)}</div>
                  </div>
                  <div class="card" style="padding:12px 14px">
                    <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:800">Voters</div>
                    <div style="font-size:22px;font-weight:900;color:var(--t1);margin-top:4px">${(election.voters || []).length}</div>
                  </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-top:16px">
                  <div>
                    <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:800;margin-bottom:10px">Candidates</div>
                    <div style="display:grid;gap:4px">${candidateRows || '<div style="color:var(--t3)">No candidates selected yet.</div>'}</div>
                  </div>
                  <div>
                    <div style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:800;margin-bottom:10px">Voters</div>
                    <div style="display:grid;gap:4px;max-height:220px;overflow:auto;padding-right:4px">${voterRows || '<div style="color:var(--t3)">No votes yet.</div>'}</div>
                  </div>
                </div>
              </div>`;
          }).join('') : '<div class="sc-empty"><h2>No elections yet</h2>Choose candidates, set voting dates and let members vote in the portal.</div>'}
        </div>
      </div>`;

    const mapSection = () => `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--t3);font-weight:800;padding-left:4px">Members Map View</div>
        <button class="btn btn-s btn-sm" onclick="setSocietyMembersView('list')">Back To Members</button>
      </div>
      ${renderSocietyMapSection(selected)}`;
    const sections = {
      overview: overviewSection,
      members: _societyMembersView === 'map' ? mapSection : membersSection,
      matrix: matrixSection,
      requests: requestsSection,
      elections: electionsSection,
      functions: () => renderSocietyFunctionsSection(selected),
      expenses: expensesSection,
      balances: balancesSection,
      report: reportSection,
    };
    const activeSection = (sections[_societyTab] || overviewSection)();

    const bankDetails = societyBankDetailsHtml(selected.society);
    return `
      <header class="sc-hero">
        <div class="sc-line">
          <div class="sc-identity">
            <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 21h18M5 21V8l7-5 7 5v13M10 21v-7h4v7"/></svg>
            <div><small>Society</small>
              <select aria-label="Selected society" onchange="openSociety(this.value)">${societyOptions}</select>
              <button onclick="showSocietyModal(${Number(selected.society.id)})">Start month · ${selected.society.start_month ? escHtml(societyMonthLabel(selected.society.start_month)) : 'Not set — set it'}</button>
            </div>
          </div>
          <div class="sc-controls">
            <div class="sc-toggle"><button aria-pressed="${!isAllTime}" onclick="setSocietyRange('month')">Month</button><button aria-pressed="${isAllTime}" onclick="setSocietyRange('all')">All time</button></div>
            <input type="month" aria-label="Contribution month" value="${escHtml(_societyMonth)}" onchange="changeSocietyMonth(this.value)" ${isAllTime ? 'disabled' : ''} min="${escHtml(selected.society.start_month || '')}">
            <button aria-label="Bank details" title="Bank details" onclick="${bankDetails ? 'const panel=document.querySelector(\'.sc-bank details\');panel.open=!panel.open' : `showSocietyModal(${Number(selected.society.id)})`}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M2 9h20L12 3 2 9ZM5 11v8m7-8v8m7-8v8M2 21h20"/></svg><span>Bank details</span></button>
            <button hidden data-wa-inbox="society" data-wa-id="${Number(selected.society.id)}" title="WhatsApp messages" aria-label="WhatsApp messages" onclick="openWhatsAppInbox('society',${Number(selected.society.id)},this.dataset.name)" data-name="${escHtml(selected.society.name || '')}"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 21l1.3-4.7A9.5 9.5 0 1 1 8 20z"/></svg><span>Messages</span><b class="wai-badge" hidden></b></button>
            <details class="sc-tools"><summary aria-label="Tools" title="Tools"><span>Tools ▾</span><b aria-hidden="true">⋯</b></summary><div>${tools}</div></details>
            <button class="sc-add" title="Add society" aria-label="Add society" onclick="showSocietyModal()"><b aria-hidden="true">+</b><span>Add society</span></button>
          </div>
        </div>
        <div class="sc-stats">
          <div><small>Members</small><b>${Number(selected.totals?.member_count ?? count)}</b>registered units</div>
          <div><small>Collected</small><b>${fmtCur(collectedTotal)}</b><div class="sc-line"><div class="sc-track"><i style="width:${percent}%"></i></div>${paidMembers.length}/${count} paid</div></div>
          <div><small>Spent</small><b>${fmtCur(spentTotal)}</b>${scopeExpenseRows.length} expense${scopeExpenseRows.length === 1 ? '' : 's'} ${isAllTime ? 'all time' : 'this month'}</div>
          <div><small>Balance</small><b>${fmtCur(balanceTotal)}</b>${balanceTotal < 0 ? 'deficit' : 'surplus'}${isAllTime ? '' : ` · all-time ${fmtCur(overallBalanceTotal)}`}</div>
        </div>
      </header>
      <div class="sc-bank">${bankDetails}</div>
      <div class="sc-panel"><nav class="sc-tabs">${tabsHtml}</nav><div class="sc-body sc-${escHtml(_societyTab)}-tab">${activeSection}</div></div>`;
  })() : `
    <div class="card" style="padding:36px;text-align:center">
      <div style="font-size:22px;font-weight:800;color:var(--t1)">Create your first society</div>
      <div style="font-size:14px;color:var(--t3);line-height:1.7;margin-top:8px">Add members, monthly dues, contribution status, society expenses, and exportable reports in one place.</div>
      <button class="btn btn-p" style="margin-top:16px" onclick="showSocietyModal()">+ Add Society</button>
    </div>`;

  const search = main.contains(document.activeElement) ? document.activeElement : null;
  const searchHandler = search?.getAttribute('oninput');
  main.innerHTML = `
    <div class="tab-content sc-page">
      ${_societiesLoading ? '<div class="card" style="padding:34px;text-align:center;color:var(--t3)">Loading societies...</div>' : `<div class="societies-main">${detailBlock}</div>`}
    </div>`;
  repairMojibakeInNode(main);
  const rail = main.querySelector('.sc-tabs');
  const current = rail?.querySelector('[aria-pressed="true"]');
  if (current) rail.scrollLeft = current.offsetLeft - (rail.clientWidth - current.offsetWidth) / 2;
  if (searchHandler) {
    const replacement = Array.from(main.querySelectorAll('input[oninput]')).find(el => el.getAttribute('oninput') === searchHandler);
    replacement?.focus({preventScroll:true});
    if (replacement?.selectionStart != null) replacement.setSelectionRange(search.selectionStart, search.selectionEnd);
  }
  if (!_societiesLoading) setupSocietyMapInteractions();
  if (!_societiesLoading && typeof refreshWhatsAppInboxButtons === 'function') refreshWhatsAppInboxButtons(main);
}

async function changeSocietyMonth(monthKey) {
  _societyMonth = monthKey || _societyMonth;
  await loadSocieties();
}

function societyBankDetailsHtml(society) {
  const b = society?.bank_details || {};
  if (!Object.values(b).some(Boolean)) return '';
  return `<details class="card" style="padding:14px 16px"><summary style="cursor:pointer;font-size:13px;font-weight:700">Society bank details</summary><div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:12px"><div style="font-size:12px;line-height:1.9">${[['Bank',b.bank_name],['Account number',b.account_number],['Customer number',b.customer_number],['Established',b.established_date ? fmtDate(b.established_date) : '']].filter(([,v])=>v).map(([k,v])=>`<div><span style="color:var(--t3)">${k}:</span> ${escHtml(v)}</div>`).join('')}</div>${b.qr_image_path ? `<img src="${escHtml(b.qr_image_path)}" alt="Society payment QR code" style="width:150px;height:150px;object-fit:contain;background:white">` : ''}</div></details>`;
}
function societyBankFieldsHtml(society) {
  const b=society.bank_details || {};
  return `<div class="fl full" style="font-weight:700;margin-top:8px">Bank details (optional)</div>
    <label class="fl">Bank name<input class="fi" id="societyBankName" maxlength="120" value="${escHtml(b.bank_name||'')}"></label>
    <label class="fl">Account number<input class="fi" id="societyAccountNumber" maxlength="80" value="${escHtml(b.account_number||'')}"></label>
    <label class="fl">Customer number<input class="fi" id="societyCustomerNumber" maxlength="80" value="${escHtml(b.customer_number||'')}"></label>
    <label class="fl full">Payment QR image (PNG, JPEG or WebP, up to 5 MB)<input class="fi" type="file" id="societyQrFile" accept="image/png,image/jpeg,image/webp" onchange="previewSocietyQr()"></label>
    <input type="hidden" id="societyQrPath" value="${escHtml(b.qr_image_path||'')}">
    <div class="fl full"><img id="societyQrPreview" src="${escHtml(b.qr_image_path||'')}" alt="Society payment QR preview" style="width:150px;height:150px;object-fit:contain;${b.qr_image_path?'':'display:none'}"><button type="button" class="btn btn-g btn-sm" onclick="clearSocietyQr()">Remove QR image</button></div>`;
}
function clearSocietyQr() {
  document.getElementById('societyQrFile').value=''; document.getElementById('societyQrPath').value='';
  document.getElementById('societyQrPreview').style.display='none';
}
function previewSocietyQr() {
  const input=document.getElementById('societyQrFile'), file=input.files?.[0];
  if (!file) return;
  if (file.size>5*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type)) {input.value='';toast('Choose a PNG, JPEG or WebP image up to 5 MB','warning');return;}
  const reader=new FileReader(); reader.onload=()=>{const image=document.getElementById('societyQrPreview');if(image){image.src=reader.result;image.style.display='block';}};reader.readAsDataURL(file);
}

function showSocietyModal(id = null) {
  const society = id ? (_societiesList.find((item) => String(item.id) === String(id)) || {}) : {};
  const layoutOptions = [
    ['','No map layout'],
    ['raman_enclave_v1','Raman Enclave Layout'],
  ].map(([value, label]) => `<option value="${escHtml(value)}" ${String(society.map_layout_key || '') === String(value) ? 'selected' : ''}>${escHtml(label)}</option>`).join('');
  const floorPlotPreset = societyMapConfiguredFloorPlots(society, getSocietyMapPreset(society));
  openSocietyForm('society', id ? 'Edit society' : 'Add society', id ? [society.name, society.location].filter(Boolean).join(' · ') : 'Set up your society and member portal', `
    <div class="sf-tabs">${['Basics','Bank & QR','Map & shops','Portal'].map(name => `<button type="button">${name}</button>`).join('')}</div>
    <div class="fg sf-settings">
      <label class="fl full">Society Name *<input class="fi" id="societyName" value="${escHtml(society.name || '')}" placeholder="e.g. Green Avenue RWA"></label>
      <label class="fl full">Location<input class="fi" id="societyLocation" value="${escHtml(society.location || '')}" placeholder="e.g. Sector 22, Chandigarh"></label>
      <label class="fl">Start Month (optional)<input class="fi" type="month" id="societyStartMonth" value="${escHtml(society.start_month || '')}"></label>
      <label class="fl">Date of establishment<input class="fi" id="societyEstablishedDate" type="date" value="${escHtml(society.bank_details?.established_date || '')}"></label>
      <small class="full">Collections, reports and PDFs begin at the start month. Leave it blank to include all history.</small>
    </div>
    <div class="fg sf-settings">${societyBankFieldsHtml(society)}</div>
    <div class="fg sf-settings">
      <label class="fl">Map Layout
        <select class="fi" id="societyMapLayout">${layoutOptions}</select>
      </label>
      <label class="fl full">GF / FF / SF Plots
        <input class="fi" id="societyMapFloorPlots" value="${escHtml(floorPlotPreset.join(', '))}" placeholder="e.g. 1, 7, 42">
      </label>
      <label class="fl full" style="display:flex;align-items:center;gap:10px;padding-top:4px">
        <input type="checkbox" id="societyShowShopsInMap" ${society.id ? (society.show_shops_in_map !== false ? 'checked' : '') : 'checked'}>
        <span>Show shops in map and map PDFs</span>
      </label>
      <label class="fl">Shop Rows In PDFs
        <select class="fi" id="societyPdfShopsMode">
          <option value="individual" ${String(society.pdf_shops_mode || 'individual') === 'summary' ? '' : 'selected'}>Show individual shops</option>
          <option value="summary" ${String(society.pdf_shops_mode || '') === 'summary' ? 'selected' : ''}>Show one shops total row</option>
        </select>
      </label>
      <label class="fl">Shop Summary Text
        <input class="fi" id="societyPdfShopsSummaryText" value="${escHtml(society.pdf_shops_summary_text || '')}" placeholder="e.g. Shops Total">
      </label>
      <small class="full">List plot numbers to split them into ground, first and second floors. Shop settings apply to maps and PDF exports.</small>
    </div>
    <div class="fg sf-settings">
      <label class="fl full" style="display:flex;align-items:center;gap:10px;padding-top:4px">
        <input type="checkbox" id="societyShowElectionsInPortal" ${society.id ? (society.show_elections_in_portal !== false ? 'checked' : '') : 'checked'}>
        <span>Show elections tab in portal/mobile</span>
      </label>
      <small class="full">You can also control visibility for each election.</small>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSociety(${id || 'null'})">${id ? 'Update' : 'Add Society'}</button>
      ${id ? `<button class="btn btn-g" style="color:var(--red)" onclick="deleteSociety(${Number(id)})">Delete</button>` : ''}
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSociety(id));
}

async function saveSociety(id = null) {
  const body = {
    bank_details: {
      bank_name: document.getElementById('societyBankName')?.value.trim() || '',
      account_number: document.getElementById('societyAccountNumber')?.value.trim() || '',
      customer_number: document.getElementById('societyCustomerNumber')?.value.trim() || '',
      established_date: document.getElementById('societyEstablishedDate')?.value || '',
      qr_image_path: document.getElementById('societyQrPath')?.value || '',
    },
    name: document.getElementById('societyName')?.value?.trim() || '',
    location: document.getElementById('societyLocation')?.value?.trim() || '',
    start_month: document.getElementById('societyStartMonth')?.value || '',
    map_layout_key: document.getElementById('societyMapLayout')?.value || '',
    map_floor_plots: document.getElementById('societyMapFloorPlots')?.value || '',
    show_shops_in_map: document.getElementById('societyShowShopsInMap')?.checked !== false,
    pdf_shops_mode: document.getElementById('societyPdfShopsMode')?.value || 'individual',
    pdf_shops_summary_text: document.getElementById('societyPdfShopsSummaryText')?.value?.trim() || '',
    show_elections_in_portal: document.getElementById('societyShowElectionsInPortal')?.checked !== false,
  };
  if (!body.name) { toast('Society name is required', 'warning'); return; }
  const file=document.getElementById('societyQrFile')?.files?.[0];
  let result;
  if (file) {
    if(file.size>5*1024*1024){toast('QR image must be at most 5 MB','warning');return;}
    const fd=new FormData();fd.append('payload',JSON.stringify(body));fd.append('attachment',file);
    try {
      const response=await fetch(id ? '/api/societies/'+Number(id) : '/api/societies',{method:id?'PUT':'POST',body:fd,credentials:'same-origin'});
      result=await response.json();
    } catch {toast('Could not upload society QR image','error');return;}
  } else result = id
    ? await api('/api/societies/'+Number(id),{method:'PUT',body})
    : await api('/api/societies',{method:'POST',body});
  if (!result?.success) { toast(result?.error || 'Could not save society.', 'error'); return; }
  closeModal();
  _selectedSocietyId = Number(result?.society?.id || id || _selectedSocietyId);
  toast(id ? 'Society updated' : 'Society added', 'success');
  await loadSocieties();
}

async function deleteSociety(id) {
  if (!await confirmDialog('Delete this society and all related members, contributions, and expenses?')) return;
  const result = await api(`/api/societies/${Number(id)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete society.', 'error'); return; }
  if (String(_selectedSocietyId) === String(id)) _selectedSocietyId = null;
  closeModal();
  toast('Society deleted', 'success');
  await loadSocieties();
}

function showSocietyMemberModal(memberId = null) {
  const member = memberId ? ((_societyDetail?.members || []).find((item) => String(item.id) === String(memberId)) || {}) : {};
  const memberPhones = societyMemberPhoneList(member);
  openSocietyForm('member', memberId ? 'Edit member' : 'Add member', memberId ? [member.member_name, member.unit_label].filter(Boolean).join(' · ') : 'Set monthly dues and portal access', `
    <div class="fg">
      <label class="fl">Member Name *<input class="fi" id="societyMemberName" value="${escHtml(member.member_name || '')}"></label>
      <label class="fl">House / shop no. *<input class="fi" id="societyMemberUnit" value="${escHtml(member.unit_label || '')}"></label>
      <label class="fl">Property Type
        <select class="fi" id="societyMemberType">
          <option value="home" ${String(member.property_type || 'home') === 'home' ? 'selected' : ''}>Home</option>
          <option value="shop" ${String(member.property_type || '') === 'shop' ? 'selected' : ''}>Shop</option>
        </select>
      </label>
      <div class="fl full"><div class="sf-line">Mobile numbers <small>Any saved number can log in to the portal</small></div>
        ${societyTagEditor('societyMemberPhone', memberPhones, 'Add mobile number')}
      </div>
      <label class="fl full">Monthly due<input class="fi" type="number" step="0.01" min="0" id="societyMemberDue" value="${escHtml(String(member.monthly_due || 0))}"></label>
      <label class="fl full sf-switch"><span>Active member<small>Inactive members cannot sign in and stay hidden unless they paid during this period.</small></span>
        <input type="checkbox" id="societyMemberActive" ${member.is_active !== false ? 'checked' : ''}>
      </label>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyMember(${memberId || 'null'})">${memberId ? 'Update' : 'Add Member'}</button>
      ${memberId ? `<button class="btn btn-g" onclick="deleteSocietyMember(${Number(memberId)})">Delete member</button>` : ''}
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyMember(memberId));
}

async function saveSocietyMember(memberId = null) {
  if (!_selectedSocietyId) return;
  const phoneNumbers = parseSocietyMemberPhoneInput(Array.from(document.querySelectorAll('#societyMemberPhone input'), input => input.value).join(','));
  const body = {
    member_name: document.getElementById('societyMemberName')?.value?.trim() || '',
    phone_number: phoneNumbers[0] || '',
    phone_numbers: phoneNumbers,
    unit_label: document.getElementById('societyMemberUnit')?.value?.trim() || '',
    monthly_due: Number(document.getElementById('societyMemberDue')?.value || 0),
    property_type: document.getElementById('societyMemberType')?.value || 'home',
    is_active: document.getElementById('societyMemberActive')?.checked !== false,
  };
  if (!body.member_name || !body.unit_label) { toast('Member name and house/shop field are required', 'warning'); return; }
  const result = memberId
    ? await api(`/api/societies/${Number(_selectedSocietyId)}/members/${Number(memberId)}`, { method: 'PUT', body })
    : await api(`/api/societies/${Number(_selectedSocietyId)}/members`, { method: 'POST', body });
  if (!result?.success) { toast(result?.error || 'Could not save member.', 'error'); return; }
  closeModal();
  toast(memberId ? 'Member updated' : 'Member added', 'success');
  await loadSocieties();
}

async function deleteSocietyMember(memberId) {
  if (!await confirmDialog('Delete this member and all their monthly contributions?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/members/${Number(memberId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete member.', 'error'); return; }
  if (document.querySelector('#modalContent.sf-member')) closeModal();
  toast('Member deleted', 'success');
  await loadSocieties();
}

function openSocietyPortalForPhone(phoneNumber) {
  const digits = String(phoneNumber || '').replace(/\D+/g, '').slice(-10);
  const url = digits ? `/society-portal?phone=${encodeURIComponent(digits)}` : '/society-portal';
  window.open(url, '_blank', 'noopener');
}

async function reviewSocietyPaymentRequest(requestId, decision) {
  const action = String(decision || '').toLowerCase();
  if (!['approved', 'rejected'].includes(action)) return;
  const confirmed = await confirmDialog(action === 'approved' ? 'Approve this payment request?' : 'Reject this payment request?');
  if (!confirmed) return;
  const result = await api(`/api/societies/payment-requests/${Number(requestId)}/review`, {
    method: 'POST',
    body: { status: action },
  });
  if (!result?.success) {
    toast(result?.error || 'Could not review payment request.', 'error');
    return;
  }
  toast(action === 'approved' ? 'Payment request approved' : 'Payment request rejected', 'success');
  await loadSocieties();
  await refreshApprovalBadges(true);
}

window.refreshApprovalBadges = refreshApprovalBadges;

function contributionHistory(member, start, selected, today, limit) {
  const amounts = member?.contributions_by_month || {};
  const monthIndex = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
  const first = start || Object.keys(amounts).sort()[0] || selected;
  const end = selected < today ? selected : today;
  const count = Math.max(0, monthIndex(end) - monthIndex(first));
  const paid = Object.keys(amounts).filter(key => key >= first && key < end && Number(amounts[key]) > 0).length;
  const rows = [];
  for (let i = 1; i <= Math.min(count, limit); i++) {
    const n = monthIndex(end) - i;
    const key = Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0');
    rows.push({ key, amount: Number(amounts[key] || 0) });
  }
  return { rows, count, paid };
}

function showSocietyContributionModal(memberId, monthKey = _societyMonth) {
  const member = (_societyDetail?.members || []).find((item) => String(item.id) === String(memberId));
  if (!member) return;
  const targetMonth = monthKey || _societyMonth;
  const drafts = new Map();
  function paymentFields(key) {
    const record = _societyDetail.contributions?.find(item => String(item.member_id) === String(memberId) && item.month_key === key);
    const current = key === _societyMonth;
    const amount = record?.amount ?? member.contributions_by_month?.[key] ?? (current ? member.selected_month_amount : 0);
    return {
      amount: Number(amount) || (current && member.selected_month_due) || member.monthly_due || 0,
      date: normalizeInputDate(record?.paid_on || (current ? member.selected_month_paid_on : '')) || todayStr(),
      notes: record?.notes ?? (current ? member.selected_month_notes || '' : ''),
    };
  }
  const initial = paymentFields(targetMonth);
  openSocietyForm('payment', `Contribution - ${escHtml(societyMemberDisplayLabel(member))}`, 'Record a monthly payment', `
    <section class="sf-history" aria-label="Payment history"></section>
    <div class="fg">
      <label class="fl">Month *<input class="fi" type="month" id="societyContributionMonth" value="${escHtml(targetMonth)}"></label>
      <label class="fl">Amount *<input class="fi" type="number" step="0.01" min="0" id="societyContributionAmount" value="${escHtml(String(initial.amount))}"></label>
      <label class="fl">Paid On<input class="fi" type="date" id="societyContributionPaidOn" value="${escHtml(initial.date)}"></label>
      <label class="fl full">Notes<textarea class="fi" rows="3" id="societyContributionNotes" placeholder="Optional note">${escHtml(initial.notes)}</textarea></label>
    </div>
    <div style="font-size:12px;color:var(--t3);margin-top:8px">Monthly due for this member is ${fmtCur(member.monthly_due || 0)}. Set amount to 0 if you want to remove this month's contribution entry.</div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyContribution(${Number(memberId)})">Save Contribution</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  const month = document.getElementById('societyContributionMonth');
  const panel = document.querySelector('#modalContent .sf-history');
  function renderHistory(limit = 3) {
    const key = month.value || _societyMonth;
    const saved = Number(member.contributions_by_month?.[key] || 0);
    const { rows, count, paid } = contributionHistory(member, _societyDetail.society.start_month, key, currentMonthStr(), limit);
    panel.innerHTML = `
      <div class="sf-line"><strong>Past payments</strong><span>${paid} of ${count} months recorded</span></div>
      ${rows.map(row => `<div class="sf-line"><span>${escHtml(societyMonthLabel(row.key))}</span>
        <b class="${row.amount > 0 ? 'recorded' : ''}">${row.amount > 0 ? 'Yes · ' + fmtCur(row.amount) : 'No'}</b></div>`).join('')}
      ${count > 3 ? '<button type="button">' + (rows.length < count ? 'Show older months' : 'Show less') + '</button>' : ''}
      <div class="sf-current">${escHtml(societyMonthLabel(key))} · ${saved > 0 ? 'Already recorded ' + fmtCur(saved) + '. Saving updates this payment.' : 'No payment recorded'}</div>`;
    const more = panel.querySelector('button');
    if (more) more.onclick = () => renderHistory(rows.length < count ? limit + 12 : 3);
  }
  let active = targetMonth;
  const amount = document.getElementById('societyContributionAmount');
  const date = document.getElementById('societyContributionPaidOn');
  const notes = document.getElementById('societyContributionNotes');
  month.addEventListener('input', () => {
    const key = month.value || _societyMonth;
    if (key === active) return;
    drafts.set(active, { amount: amount.value, date: date.value, notes: notes.value });
    active = key;
    const fields = drafts.get(key) || paymentFields(key);
    amount.value = fields.amount;
    date.value = fields.date;
    notes.value = fields.notes;
    amount.dispatchEvent(new Event('input'));
    renderHistory();
  });
  renderHistory();
  bindModalSubmit(() => saveSocietyContribution(memberId));
}

async function saveSocietyContribution(memberId) {
  const body = {
    month_key: document.getElementById('societyContributionMonth')?.value || _societyMonth,
    amount: Number(document.getElementById('societyContributionAmount')?.value || 0),
    paid_on: document.getElementById('societyContributionPaidOn')?.value || '',
    notes: document.getElementById('societyContributionNotes')?.value?.trim() || '',
  };
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/contributions/${Number(memberId)}`, { method: 'PUT', body });
  if (!result?.success) { toast(result?.error || 'Could not save contribution.', 'error'); return; }
  closeModal();
  _societyMonth = body.month_key || _societyMonth;
  toast('Contribution saved', 'success');
  await loadSocieties();
}

function showSocietyExpenseModal(expenseId = null, defaults = {}) {
  const expense = expenseId ? ((_societyDetail?.expenses || []).find((item) => String(item.id) === String(expenseId)) || {}) : {};
  const members = Array.isArray(_societyDetail?.members) ? _societyDetail.members : [];
  const forcedEntryType = defaults.force_entry_type || defaults.fixed_entry_type
    ? normalizeSocietyEntryTypeClient(defaults.force_entry_type || defaults.fixed_entry_type)
    : '';
  const selectedEntryType = normalizeSocietyEntryTypeClient(forcedEntryType || expense.entry_type || defaults.entry_type || 'expense');
  const paidByMemberId = expense.paid_by_member_id != null
    ? String(expense.paid_by_member_id)
    : (defaults.paid_by_member_id != null ? String(defaults.paid_by_member_id) : '');
  _societyExpenseDraftType = selectedEntryType || 'expense';
  _societyExpenseDraftPaidById = paidByMemberId;
  _societyExpenseDraftForcedType = forcedEntryType || '';
  const modalTitle = expenseId
    ? 'Edit Society Expense'
    : (selectedEntryType === 'balance_add'
      ? 'Add Balance Entry'
      : selectedEntryType === 'balance_subtract'
        ? 'Add Balance Deduction'
        : 'Add Society Expense');
  const saveLabel = expenseId
    ? 'Update Expense'
    : (selectedEntryType === 'balance_add'
      ? 'Save Balance Entry'
      : selectedEntryType === 'balance_subtract'
        ? 'Save Balance Deduction'
        : 'Add Expense');
  const memberOptions = [
    `<option value="">-- No member --</option>`,
    ...members.map((member) => `<option value="${Number(member.id)}" ${paidByMemberId === String(member.id) ? 'selected' : ''}>${escHtml(societyMemberDisplayLabel(member))}</option>`),
  ].join('');
  openSocietyForm('expense', modalTitle, _societyDetail.society.name, `
    <div class="fg">
      <label class="fl">Type
        <select class="fi" id="societyExpenseType">
          <option value="expense" ${selectedEntryType === 'expense' ? 'selected' : ''}>Expense</option>
          <option value="balance_add" ${selectedEntryType === 'balance_add' ? 'selected' : ''}>Balance Add</option>
          <option value="balance_subtract" ${selectedEntryType === 'balance_subtract' ? 'selected' : ''}>Balance Subtract</option>
        </select>
      </label>
      ${forcedEntryType ? `<div style="margin-top:-2px;font-size:12px;color:var(--t3)">Opened from balance flow. Default type is ${escHtml(societyEntryTypeLabel(forcedEntryType))}.</div>` : ''}
      <label class="fl">Date *<input class="fi" type="date" id="societyExpenseDate" value="${escHtml(normalizeInputDate(expense.expense_date) || todayStr())}"></label>
      <label class="fl">Amount *<input class="fi" type="number" step="0.01" min="0.01" id="societyExpenseAmount" value="${escHtml(String(expense.amount || ''))}"></label>
      <label class="fl full">Title *<input class="fi" id="societyExpenseTitle" value="${escHtml(expense.title || defaults.title || '')}" placeholder="e.g. Security Guard Salary"></label>
      <label class="fl">Category<input class="fi" id="societyExpenseCategory" value="${escHtml(expense.category || defaults.category || '')}" placeholder="e.g. Salary, Repair"></label>
      <label class="fl">Paid By Member
        <select class="fi" id="societyExpensePaidByMember">
          ${memberOptions}
        </select>
      </label>
      <label class="fl full">Notes<textarea class="fi" rows="3" id="societyExpenseNotes" placeholder="Optional note">${escHtml(expense.notes || '')}</textarea></label>
      <label class="fl full">Attachment / Receipt
        <input class="fi" type="file" id="societyExpenseAttachment" accept="image/*,application/pdf">
      </label>
      <label class="fl full" style="display:flex;align-items:center;gap:10px;padding-top:4px">
        <input type="checkbox" id="societyExpenseShowAttachmentInPortal" ${expense.show_attachment_in_portal !== false ? 'checked' : ''}>
        <span>Show this attachment in portal/mobile</span>
      </label>
      ${expense.attachment_path ? `
        <div class="fl full" style="font-size:12px;color:var(--t3);line-height:1.6">
          Current file: <button type="button" class="society-attachment-link" onclick='showSocietyAttachmentViewer(${JSON.stringify(String(expense.attachment_path || ''))}, ${JSON.stringify(String(expense.attachment_name || expense.title || 'Attachment'))})'>${escHtml(expense.attachment_name || 'View attachment')}</button>
          <input type="hidden" id="societyExpenseExistingAttachmentPath" value="${escHtml(expense.attachment_path || '')}">
          <input type="hidden" id="societyExpenseExistingAttachmentName" value="${escHtml(expense.attachment_name || '')}">
        </div>
      ` : `
        <input type="hidden" id="societyExpenseExistingAttachmentPath" value="">
        <input type="hidden" id="societyExpenseExistingAttachmentName" value="">
      `}
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyExpense(${expenseId || 'null'})">${saveLabel}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyExpense(expenseId));
}

async function saveSocietyExpense(expenseId = null) {
  const expenseDate = document.getElementById('societyExpenseDate')?.value || todayStr();
  const entryTypeSelect = document.getElementById('societyExpenseType');
  const paidBySelect = document.getElementById('societyExpensePaidByMember');
  const attachmentInput = document.getElementById('societyExpenseAttachment');
  const selectedEntryType = normalizeSocietyEntryTypeClient(entryTypeSelect?.value || _societyExpenseDraftForcedType || _societyExpenseDraftType || 'expense');
  const selectedPaidByMemberId = paidBySelect?.value != null && String(paidBySelect.value).trim() !== ''
    ? Number(paidBySelect.value)
    : (_societyExpenseDraftPaidById !== '' ? Number(_societyExpenseDraftPaidById) : null);
  const body = {
    expense_date: expenseDate,
    month_key: String(expenseDate).slice(0, 7),
    title: document.getElementById('societyExpenseTitle')?.value?.trim() || '',
    category: document.getElementById('societyExpenseCategory')?.value?.trim() || '',
    amount: Number(document.getElementById('societyExpenseAmount')?.value || 0),
    notes: document.getElementById('societyExpenseNotes')?.value?.trim() || '',
    entry_type: selectedEntryType,
    type: selectedEntryType,
    entry_kind: selectedEntryType,
    kind: selectedEntryType,
    balance_type: selectedEntryType,
    society_entry_type: selectedEntryType,
    balance_direction: selectedEntryType,
    is_balance_entry: selectedEntryType !== 'expense',
    paid_by_member_id: selectedPaidByMemberId,
    attachment_path: document.getElementById('societyExpenseExistingAttachmentPath')?.value || '',
    attachment_name: document.getElementById('societyExpenseExistingAttachmentName')?.value || '',
    show_attachment_in_portal: document.getElementById('societyExpenseShowAttachmentInPortal')?.checked !== false,
  };
  const normalizedEntryType = normalizeSocietyEntryTypeClient(body.entry_type || body.entryType || body.entry_kind || body.kind || body.balance_type || body.type || 'expense');
  const payload = {
    ...body,
    entry_type: normalizedEntryType,
    type: normalizedEntryType,
    entry_kind: normalizedEntryType,
    kind: normalizedEntryType,
    balance_type: normalizedEntryType,
    society_entry_type: normalizedEntryType,
    balance_direction: normalizedEntryType,
    is_balance_entry: normalizedEntryType !== 'expense',
  };
  if (!body.title || !(body.amount > 0)) { toast(`${societyEntryTypeLabel(normalizedEntryType)} title and amount are required`, 'warning'); return; }
  const fd = new FormData();
  Object.entries(payload).forEach(([key, value]) => {
    if (value == null) return;
    if (Array.isArray(value)) {
      fd.append(key, JSON.stringify(value));
      return;
    }
    fd.append(key, String(value));
  });
  if (attachmentInput?.files?.[0]) fd.append('attachment', attachmentInput.files[0]);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/expenses${expenseId ? `/${Number(expenseId)}` : ''}`, {
    method: expenseId ? 'PUT' : 'POST',
    body: fd,
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.success) { toast(result?.error || `Could not save ${societyEntryTypeLabel(normalizedEntryType).toLowerCase()}.`, 'error'); return; }
  closeModal();
  _societyMonth = payload.month_key || _societyMonth;
  _societyExpenseDraftForcedType = '';
  toast(expenseId ? `${societyEntryTypeLabel(normalizedEntryType)} updated` : `${societyEntryTypeLabel(normalizedEntryType)} added`, 'success');
  await loadSocieties();
}

// ── Society money tabs: expenses, balances, report ─────────────────────────
let _societyExpenseCat = 'all';
let _societyExpenseSearch = '';
let _societyReportRange = 'all';
let _societyReportSel = '';

function setSocietyExpenseCat(value) { _societyExpenseCat = String(value || 'all'); renderSocietiesPage(); }
function setSocietyExpenseSearch(value) { _societyExpenseSearch = String(value || ''); renderSocietiesPage(); }
function setSocietyReportRange(value) { _societyReportRange = String(value || 'all'); _societyReportSel = ''; renderSocietiesPage(); }
function setSocietyReportSel(value) { _societyReportSel = String(value || ''); renderSocietiesPage(); }

const SCM_KNOWN_CATS = { salary: 1, utilities: 3, electricity: 3, water: 3, cleaning: 4, garbage: 4, garden: 0, repair: 5, maintenance: 5, event: 2, festival: 2 };
function societyExpenseCatTone(category) {
  const key = String(category || '').trim().toLowerCase();
  if (!key) return 6;
  if (SCM_KNOWN_CATS[key] != null) return SCM_KNOWN_CATS[key];
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % 6;
}

function societyMoneyIcon(path, size = 14) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

function societyMoneyInitials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0] || '').join('').toUpperCase() || '?';
}

function renderSocietyExpensesSection(selected) {
  const isAllTime = _societyRange === 'all';
  const monthLabel = societyMonthLabel(_societyMonth);
  const scope = isAllTime ? (selected.expenses || []) : (selected.month_expenses || []);
  const rows = scope.filter(entry => normalizeSocietyEntryTypeClient(entry?.entry_type || 'expense') === 'expense');
  const members = Array.isArray(selected.members) ? selected.members : [];
  const unitOf = (id) => members.find(m => String(m.id) === String(id))?.unit_label || '';
  const total = rows.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const catMap = new Map();
  rows.forEach(entry => {
    const cat = String(entry.category || '').trim() || 'Other';
    catMap.set(cat, (catMap.get(cat) || 0) + Number(entry.amount || 0));
  });
  const cats = [...catMap.entries()].sort((a, b) => b[1] - a[1]);
  const activeCat = _societyExpenseCat !== 'all' && catMap.has(_societyExpenseCat) ? _societyExpenseCat : 'all';
  const needle = _societyExpenseSearch.trim().toLowerCase();
  const shown = rows
    .filter(entry => activeCat === 'all' || (String(entry.category || '').trim() || 'Other') === activeCat)
    .filter(entry => !needle || [entry.title, entry.category, entry.notes, entry.paid_by_member_name, fmtDate(entry.expense_date)]
      .some(value => String(value || '').toLowerCase().includes(needle)))
    .sort((a, b) => String(b.expense_date || '').localeCompare(String(a.expense_date || '')) || Number(b.amount || 0) - Number(a.amount || 0));
  const shownTotal = shown.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const seg = total > 0 ? cats.map(([cat, value]) => `<i class="scm-c${societyExpenseCatTone(cat === 'Other' ? '' : cat)}" style="width:${(value * 100 / total).toFixed(2)}%" title="${escHtml(cat)} ${escHtml(fmtCur(value))}"></i>`).join('') : '';
  const chips = cats.length ? [['all', total], ...cats].map(([cat, value]) => {
    const on = cat === activeCat;
    const tone = cat === 'all' ? 'all' : societyExpenseCatTone(cat === 'Other' ? '' : cat);
    return `<button type="button" class="scm-chip${on ? ' on' : ''}" aria-pressed="${on}" onclick='setSocietyExpenseCat(${JSON.stringify(cat)})'><span class="scm-dot scm-c${tone}"></span>${cat === 'all' ? 'All' : escHtml(cat)}<b>${escHtml(fmtCur(value))}</b></button>`;
  }).join('') : '';
  const quick = [['Security guard salary', 'Salary'], ['Electricity bill', 'Utilities'], ['Garbage collection', 'Cleaning'], ['Repair', 'Repair']]
    .map(([title, category]) => `<button type="button" class="scm-quick" onclick='showSocietyExpenseModal(null, ${JSON.stringify({ title, category })})'>+ ${escHtml(title)}</button>`).join('');
  const rowHtml = shown.map(entry => {
    const date = String(entry.expense_date || '').slice(0, 10).split('-');
    const monthShort = date[1] ? ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][Number(date[1]) - 1] || '' : '';
    const cat = String(entry.category || '').trim();
    const tone = societyExpenseCatTone(cat);
    const payer = entry.paid_by_member_name ? `${entry.paid_by_member_name}${unitOf(entry.paid_by_member_id) ? ` · ${unitOf(entry.paid_by_member_id)}` : ''}` : 'Society fund';
    const attach = entry.attachment_path
      ? `<button type="button" class="scm-attach" title="View receipt${entry.show_attachment_in_portal === false ? ' (hidden in portal)' : ''}" aria-label="View receipt" onclick='event.stopPropagation();showSocietyAttachmentViewer(${JSON.stringify(String(entry.attachment_path || ''))}, ${JSON.stringify(String(entry.attachment_name || entry.title || 'Attachment'))})'>${societyMoneyIcon('M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8', 12)}</button>`
      : '';
    return `
      <div class="scm-erow scm-row">
        <span class="scm-date"><b>${escHtml(String(Number(date[2] || 0) || ''))}</b><small>${escHtml(monthShort)}</small></span>
        <div class="scm-title" role="button" tabindex="0" onclick="showSocietyExpenseModal(${Number(entry.id)})">
          <span class="scm-title-line"><span>${escHtml(entry.title || 'Expense')}</span>${attach}</span>
          <small><span class="scm-m-only"><b class="scm-t${tone}">${escHtml(cat || 'Other')}</b> · ${escHtml(payer)}</span><span class="scm-hide-m">${escHtml(entry.notes || fmtDate(entry.expense_date))}</span></small>
        </div>
        <span class="scm-hide-m"><span class="scm-pill scm-c${tone}-soft">${escHtml(cat || 'Other')}</span></span>
        <span class="scm-hide-m scm-payer"><span class="scm-av${entry.paid_by_member_name ? '' : ' fund'}">${entry.paid_by_member_name ? escHtml(societyMoneyInitials(entry.paid_by_member_name)) : '₹'}</span><span>${escHtml(payer)}</span></span>
        <b class="scm-amt scm-red">${escHtml(fmtCur(entry.amount || 0))}</b>
        <span class="scm-ract scm-hide-m">
          <button type="button" class="scm-ib" title="Edit" aria-label="Edit ${escHtml(entry.title || 'expense')}" onclick="showSocietyExpenseModal(${Number(entry.id)})">${societyMoneyIcon('M4 20h4L19 9l-4-4L4 16z M14 6l4 4', 13)}</button>
          <button type="button" class="scm-ib danger" title="Delete" aria-label="Delete ${escHtml(entry.title || 'expense')}" onclick="deleteSocietyExpense(${Number(entry.id)})">${societyMoneyIcon('M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', 13)}</button>
        </span>
      </div>`;
  }).join('');
  return `
    <div class="scm-card">
      <div class="scm-bar">
        <div class="scm-head"><h3>Society expenses</h3><small>${escHtml(isAllTime ? 'All time' : monthLabel)} · ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} · ${escHtml(fmtCur(total))}</small></div>
        <label class="scm-search">${societyMoneyIcon('M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14z M20 20l-3.5-3.5', 13)}<input type="search" aria-label="Search expenses" placeholder="Search title, category or member" value="${escHtml(_societyExpenseSearch)}" oninput="setSocietyExpenseSearch(this.value)"></label>
        <button type="button" class="scm-btn ghost" onclick="showSocietyExcelImportModal('expenses')">${societyMoneyIcon('M4 4h16v16H4z M4 10h16 M10 4v16', 13)}<span>Import Excel</span></button>
        <button type="button" class="scm-btn ghost" onclick="downloadSocietyExpensesPdf()">${societyMoneyIcon('M6 3h9l4 4v14H6z M9 12h7 M9 16h7', 13)}<span>PDF</span></button>
        <button type="button" class="scm-btn primary scm-hide-m" onclick="showSocietyExpenseModal()">+ Add expense</button>
      </div>
      ${cats.length ? `<div class="scm-cats"><div class="scm-seg">${seg}</div><div class="scm-chips">${chips}</div></div>` : ''}
      <div class="scm-erow scm-th scm-hide-m"><span>DATE</span><span>EXPENSE</span><span>CATEGORY</span><span>PAID BY</span><span style="text-align:right">AMOUNT</span><span></span></div>
      ${rowHtml || `<div class="scm-empty"><span>${rows.length ? 'Nothing matches your search.' : `No expenses recorded ${isAllTime ? 'yet' : `for ${escHtml(monthLabel)}`}.`}</span>${rows.length ? '' : `<div>${quick}</div>`}</div>`}
      <div class="scm-foot"><span>${needle || activeCat !== 'all' ? 'Filtered total' : (isAllTime ? 'Total till today' : `Total ${escHtml(monthLabel)}`)}</span><b class="scm-red">${escHtml(fmtCur(shownTotal))}</b></div>
    </div>
    <button type="button" class="scm-fab" onclick="showSocietyExpenseModal()">+ Expense</button>`;
}

function renderSocietyBalancesSection(selected) {
  const totals = selected.totals || {};
  const owed = Number(totals.member_owed_gross_total || 0);
  const settled = Number(totals.member_settled_total || 0);
  const left = Number(totals.member_owed_total || 0);
  const pct = owed > 0 ? Math.min(100, settled * 100 / owed) : 0;
  const rows = Array.isArray(selected.member_balances) ? selected.member_balances : [];
  const adjustments = Array.isArray(selected.balance_entries) ? selected.balance_entries : [];
  const adjNet = Number(totals.overall_balance_adjustment || 0);
  const rowHtml = rows.map(row => {
    const gross = Number(row.amount || 0);
    const paid = Number(row.settled_amount || 0);
    const remaining = Number(row.remaining_amount || 0);
    const p = gross > 0 ? Math.min(100, paid * 100 / gross) : 0;
    const count = Number(row.settlement_count || 0);
    const id = Number(row.member_id);
    return `
      <div class="scm-brow scm-row">
        <button type="button" class="scm-member" onclick="showSocietyMemberLedgerModal(${id})">
          <span class="scm-av big">${escHtml(societyMoneyInitials(row.member_name))}</span>
          <span><b>${escHtml(row.member_name || 'Member')}</b><small><span class="scm-m-only">House ${escHtml(row.unit_label || '-')} · </span>${count} settlement${count === 1 ? '' : 's'}<span class="scm-m-only"> · ${Number(row.expense_count || 0)} exp.</span></small></span>
        </button>
        <span class="scm-hide-m scm-mono">${escHtml(row.unit_label || '-')}</span>
        <span class="scm-prog"><span class="scm-track"><i class="${p >= 100 ? 'done' : 'part'}" style="width:${p.toFixed(1)}%"></i></span><small>${escHtml(fmtCur(paid))} of ${escHtml(fmtCur(gross))}</small></span>
        <span class="scm-rem"><span class="scm-pill ${remaining > 0 ? 'due' : 'ok'}">${remaining > 0 ? `${escHtml(fmtCur(remaining))} due` : '✓ Settled'}</span></span>
        <span class="scm-hide-m scm-mono" style="text-align:center">${Number(row.expense_count || 0)}</span>
        <span class="scm-hide-m scm-acts">
          <button type="button" class="scm-ib" title="Ledger" aria-label="Ledger for ${escHtml(row.member_name || 'member')}" onclick="showSocietyMemberLedgerModal(${id})">${societyMoneyIcon('M6 3h9l4 4v14H6z M9 11h7 M9 15h7', 14)}</button>
          <button type="button" class="scm-ib pri" title="Record settlement" aria-label="Settle ${escHtml(row.member_name || 'member')}" onclick="showSocietyMemberLedgerModal(${id})">₹</button>
        </span>
      </div>`;
  }).join('');
  const adjHtml = adjustments.map(entry => {
    const up = normalizeSocietyEntryTypeClient(entry.entry_type) === 'balance_add';
    const value = Math.abs(Number(entry.amount || 0));
    return `
      <div class="scm-adj scm-row">
        <span class="scm-sign ${up ? 'up' : 'down'}">${up ? '+' : '−'}</span>
        <button type="button" class="scm-title" onclick="showSocietyExpenseModal(${Number(entry.id)})"><span class="scm-title-line"><span>${escHtml(entry.title || 'Balance entry')}</span></span><small>${escHtml(fmtDate(entry.expense_date))} · ${up ? 'Top-up' : 'Deduction'}${entry.notes ? ` · ${escHtml(entry.notes)}` : ''}</small></button>
        <b class="scm-amt ${up ? 'scm-green' : 'scm-red'}">${up ? '+' : '−'}${escHtml(fmtCur(value))}</b>
        <button type="button" class="scm-ib danger scm-ract" title="Delete" aria-label="Delete ${escHtml(entry.title || 'adjustment')}" onclick="deleteSocietyExpense(${Number(entry.id)})">${societyMoneyIcon('M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', 13)}</button>
      </div>`;
  }).join('');
  return `
    <div class="scm-card">
      <div class="scm-bar">
        <div class="scm-head"><h3>Member ledger</h3><small class="scm-hide-m">What each member paid for the society, what's settled, and what's left</small><small class="scm-m-only">Owed, settled and left per member</small></div>
        <button type="button" class="scm-btn primary scm-hide-m" onclick="showSocietyExpenseModal(null, { entry_type: 'balance_add', force_entry_type: 'balance_add' })">+ Balance entry</button>
      </div>
      <div class="scm-pad">
        <div class="scm-k3">
          <div class="scm-kt neutral"><small>OWED TO MEMBERS</small><b>${escHtml(fmtCur(owed))}</b></div>
          <div class="scm-kt good"><small>SETTLED</small><b>${escHtml(fmtCur(settled))}</b></div>
          <div class="scm-kt ${left > 0 ? 'bad' : 'neutral'}"><small>STILL TO PAY</small><b>${escHtml(fmtCur(left))}</b></div>
        </div>
        <div class="scm-settled"><span class="scm-track"><i class="done" style="width:${pct.toFixed(1)}%"></i></span><span><b>${Math.round(pct)}%</b> settled</span></div>
      </div>
      <div class="scm-brow scm-th scm-hide-m"><span>MEMBER</span><span>UNIT</span><span>SETTLED OF OWED</span><span style="text-align:right">REMAINING</span><span style="text-align:center">EXP.</span><span></span></div>
      ${rowHtml || '<div class="scm-empty"><span>No member has paid for the society yet.</span></div>'}
      <div class="scm-foot scm-hide-m"><span>${rows.length} member${rows.length === 1 ? '' : 's'} · gross owed</span><b class="scm-mono">${escHtml(fmtCur(owed))} · settled ${escHtml(fmtCur(settled))} · left ${escHtml(fmtCur(left))}</b></div>
      <div class="scm-adjbox">
        <div class="scm-bar flat">
          <div class="scm-head"><h4>Bank balance adjustments</h4><small>Top-ups and deductions that change the society balance</small></div>
          <span class="scm-net">Net <b class="${adjNet < 0 ? 'scm-red' : 'scm-green'}">${escHtml(fmtCur(adjNet))}</b></span>
          <button type="button" class="scm-btn ghost pri" onclick="showSocietyExpenseModal(null, { entry_type: 'balance_add' })">+ Adjust</button>
        </div>
        ${adjHtml || '<div class="scm-dashed">No bank balance adjustments yet.</div>'}
      </div>
    </div>
    <button type="button" class="scm-fab" onclick="showSocietyExpenseModal(null, { entry_type: 'balance_add', force_entry_type: 'balance_add' })">+ Balance entry</button>`;
}

function renderSocietyReportSection(selected) {
  const totals = selected.totals || {};
  const all = Array.isArray(selected.month_summary) ? selected.month_summary : [];
  const years = [...new Set(all.map(row => String(row.month_key || '').slice(0, 4)).filter(Boolean))];
  const latestYear = years[years.length - 1] || '';
  const ranges = [['all', 'All'], ...(latestYear ? [[`y${latestYear}`, latestYear]] : []), ['l12', 'Last 12'], ['l6', 'Last 6']];
  const range = ranges.some(([key]) => key === _societyReportRange) ? _societyReportRange : 'all';
  const rows = range === 'all' ? all
    : range.startsWith('y') ? all.filter(row => String(row.month_key || '').startsWith(range.slice(1)))
    : all.slice(-Number(range.slice(1)));
  const memberCount = Number(totals.member_count || 0);
  const sum = (key) => rows.reduce((acc, row) => acc + Number(row[key] || 0), 0);
  const rc = sum('collected'); const re = sum('spent'); const rn = sum('balance'); const ra = sum('balance_adjustment');
  const hasAdj = all.some(row => Number(row.balance_adjustment || 0) !== 0);
  const selKey = rows.some(row => row.month_key === _societyReportSel) ? _societyReportSel
    : (rows.some(row => row.month_key === _societyMonth) ? _societyMonth : (rows[rows.length - 1]?.month_key || ''));
  const sel = rows.find(row => row.month_key === selKey) || null;
  const mx = Math.max(1, ...rows.flatMap(row => [Number(row.collected || 0), Number(row.spent || 0)]));
  const mxn = Math.max(1, ...rows.map(row => Math.abs(Number(row.balance || 0))));
  const monthShort = (key) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(String(key).slice(5, 7)) - 1] || '';
  const many = rows.length > 8;
  const bars = rows.map((row, i) => {
    const c = Number(row.collected || 0); const e = Number(row.spent || 0); const n = Number(row.balance || 0);
    const on = row.month_key === selKey;
    const showYear = i === 0 || String(row.month_key).slice(5, 7) === '01';
    return {
      bar: `<button type="button" class="scm-bar-col${on ? ' on' : ''}" title="${escHtml(societyMonthLabel(row.month_key))}: collected ${escHtml(fmtCur(c))}, expenses ${escHtml(fmtCur(e))}" aria-label="${escHtml(societyMonthLabel(row.month_key))}" onclick="setSocietyReportSel('${escHtml(row.month_key)}')"><i class="in" style="height:${c ? Math.max(3, c * 100 / mx).toFixed(1) : 0}%"></i><i class="out" style="height:${e ? Math.max(3, e * 100 / mx).toFixed(1) : 0}%"></i></button>`,
      net: `<span class="scm-net-col ${n >= 0 ? 'pos' : 'neg'}" title="Net ${escHtml(fmtCur(n))}"><i style="height:${n ? Math.max(2, Math.abs(n) / mxn * 14).toFixed(1) : 0}px"></i></span>`,
      label: `<span class="scm-lab${on ? ' on' : ''}"><span><span class="${many ? 'scm-hide-m' : ''}">${monthShort(row.month_key)}</span>${many ? `<span class="scm-m-only">${monthShort(row.month_key).charAt(0)}</span>` : ''}</span><small>${showYear ? `'${String(row.month_key).slice(2, 4)}` : ''}</small></span>`,
    };
  });
  const rowCls = hasAdj ? 'scm-rrow adj' : 'scm-rrow';
  const tableRows = rows.slice().reverse().map(row => {
    const n = Number(row.balance || 0);
    const paid = Number(row.paid_count || 0);
    const pw = memberCount ? Math.min(100, paid * 100 / memberCount) : 0;
    return `
      <button type="button" class="${rowCls} scm-row${row.month_key === selKey ? ' on' : ''}" onclick="setSocietyReportSel('${escHtml(row.month_key)}')">
        <span class="scm-rm"><b>${escHtml(societyMonthLabel(row.month_key))}</b><small class="scm-m-only">${paid}/${memberCount} paid · <span class="scm-green">${escHtml(fmtCur(row.collected || 0))}</span> in · <span class="scm-red">${escHtml(fmtCur(row.spent || 0))}</span> out</small></span>
        <span class="scm-hide-m scm-paid"><span class="scm-track"><i class="soft" style="width:${pw.toFixed(1)}%"></i></span><small>${paid}/${memberCount}</small></span>
        <span class="scm-hide-m scm-mono scm-green scm-r">${escHtml(fmtCur(row.collected || 0))}</span>
        <span class="scm-hide-m scm-mono scm-red scm-r">${escHtml(fmtCur(row.spent || 0))}</span>
        <b class="scm-mono scm-r ${n < 0 ? 'scm-red' : 'scm-green'}">${escHtml(fmtCur(n))}</b>
        ${hasAdj ? `<span class="scm-hide-m scm-mono scm-r">${escHtml(fmtCur(row.balance_adjustment || 0))}</span>` : ''}
      </button>`;
  }).join('');
  const rangeLabel = rows.length ? `${societyMonthLabel(rows[0].month_key)} – ${societyMonthLabel(rows[rows.length - 1].month_key)} · ${rows.length} month${rows.length === 1 ? '' : 's'}` : 'No months yet';
  const selNet = sel ? Number(sel.balance || 0) : 0;
  return `
    <div class="scm-card">
      <div class="scm-bar">
        <div class="scm-head"><h3>Collection vs expenses</h3><small>${escHtml(rangeLabel)}</small></div>
        <div class="scm-seg-group" role="group" aria-label="Report range">${ranges.map(([key, label]) => `<button type="button" aria-pressed="${key === range}" onclick="setSocietyReportRange('${key}')">${escHtml(label)}</button>`).join('')}</div>
        <button type="button" class="scm-btn ghost scm-hide-m" onclick="showSocietyCustomPdfModal()">Custom PDF</button>
        <button type="button" class="scm-btn primary scm-hide-m" onclick="downloadSocietyReportPdf()">Report PDF</button>
      </div>
      <div class="scm-k4 scm-pad0">
        <div class="scm-kt good"><small>TOTAL COLLECTED</small><b>${escHtml(fmtCur(rc))}</b></div>
        <div class="scm-kt bad"><small>TOTAL EXPENSES</small><b>${escHtml(fmtCur(re))}</b></div>
        <div class="scm-kt warn"><small>NET BALANCE</small><b class="${rn < 0 ? 'scm-red' : ''}">${escHtml(fmtCur(rn))}</b></div>
        <div class="scm-kt neutral"><small>OWED TO MEMBERS</small><b>${escHtml(fmtCur(totals.member_owed_total || 0))}</b></div>
      </div>
      ${rows.length ? `
      <div class="scm-chart">
        <div class="scm-chart-top">
          <span class="scm-legend"><span><i class="in"></i>Collected</span><span><i class="out"></i>Expenses</span></span>
          ${sel ? `<span class="scm-tip"><b>${escHtml(societyMonthLabel(sel.month_key))}</b><span class="in">↑ ${escHtml(fmtCur(sel.collected || 0))}</span><span class="out">↓ ${escHtml(fmtCur(sel.spent || 0))}</span><span class="${selNet >= 0 ? 'pos' : 'neg'}">${selNet >= 0 ? '+' : ''}${escHtml(fmtCur(selNet))}</span></span>` : ''}
        </div>
        <div class="scm-bars">${bars.map(b => b.bar).join('')}</div>
        <div class="scm-nets">${bars.map(b => b.net).join('')}</div>
        <div class="scm-labs">${bars.map(b => b.label).join('')}</div>
        <small class="scm-note">Small bars under the chart are each month's net (green surplus, red shortfall). Click a month for details.</small>
      </div>
      <div class="${rowCls} scm-th scm-hide-m"><span>MONTH</span><span>PAID MEMBERS</span><span class="scm-r">COLLECTED</span><span class="scm-r">EXPENSES</span><span class="scm-r">BALANCE</span>${hasAdj ? '<span class="scm-r">ADJUSTMENT</span>' : ''}</div>
      ${tableRows}
      <div class="${rowCls} scm-total"><b>${range === 'all' ? 'All time' : 'Total'}</b><span class="scm-hide-m">—</span><b class="scm-hide-m scm-mono scm-green scm-r">${escHtml(fmtCur(rc))}</b><b class="scm-hide-m scm-mono scm-red scm-r">${escHtml(fmtCur(re))}</b><b class="scm-mono scm-r ${rn < 0 ? 'scm-red' : 'scm-green'}">${escHtml(fmtCur(rn))}</b>${hasAdj ? `<b class="scm-hide-m scm-mono scm-r">${escHtml(fmtCur(ra))}</b>` : ''}</div>
      ` : '<div class="scm-empty"><span>No monthly report data yet.</span></div>'}
    </div>
    <button type="button" class="scm-fab" onclick="downloadSocietyReportPdf()">Report PDF</button>`;
}

async function deleteSocietyExpense(expenseId) {
  if (!await confirmDialog('Delete this society expense?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/expenses/${Number(expenseId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete expense.', 'error'); return; }
  toast('Expense deleted', 'success');
  await loadSocieties();
}

function societyBankSelect(fn, entry, label) {
  const banks = [...new Set([...(fn.bank_accounts || []), entry.bank_name].filter(Boolean))];
  if (!banks.length) return '';
  return `<label class="fl full">${label}
    <select class="fi" id="functionEntryBank">
      <option value="">Unassigned</option>
      ${banks.map(name => `<option value="${escHtml(name)}" ${entry.bank_name === name ? 'selected' : ''}>${escHtml(name)}</option>`).join('')}
    </select>
  </label>`;
}

function showSocietyFunctionModal(functionId = null) {
  if (!_selectedSocietyId) return;
  const societyFunction = functionId ? ((_societyDetail?.functions || []).find((item) => String(item.id) === String(functionId)) || {}) : {};
  openSocietyForm('function', functionId ? 'Edit function' : 'Add function', 'Plan an event and track money in and out', `
    <div class="sf-split"><div class="fg">
      <label class="fl full">Function Name *<input class="fi" id="societyFunctionName" value="${escHtml(societyFunction.function_name || '')}" placeholder="e.g. Navratri Celebration"></label>
      <label class="fl">Function Date *<input class="fi" type="date" id="societyFunctionDate" value="${escHtml(normalizeInputDate(societyFunction.function_date) || todayStr())}"></label>
      <label class="fl">Estimated Budget<input class="fi" type="number" step="0.01" min="0" id="societyFunctionBudget" value="${escHtml(String(societyFunction.estimated_budget ?? ''))}" placeholder="0.00"></label>
      <label class="fl">Status
        <select class="fi" id="societyFunctionStatus">
          <option value="planned" ${String(societyFunction.status || 'planned') === 'planned' ? 'selected' : ''}>Planned</option>
          <option value="upcoming" ${String(societyFunction.status || '') === 'upcoming' ? 'selected' : ''}>Upcoming</option>
          <option value="completed" ${String(societyFunction.status || '') === 'completed' ? 'selected' : ''}>Completed</option>
          <option value="cancelled" ${String(societyFunction.status || '') === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select>
      </label>
      <div class="fl full">
        <div class="sf-line">Collect money into <small>Changes apply to new entries</small></div>
        ${societyTagEditor('functionBanks', societyFunction.bank_accounts || [], '+ Add account')}
      </div>
      <label class="fl full">Notes<textarea class="fi" rows="2" id="societyFunctionNotes" placeholder="Optional — venue, timings, volunteers…">${escHtml(societyFunction.notes || '')}</textarea></label>
    </div>
    <div class="sf-side">
      <label class="fl full"><b class="sf-kicker">Banner</b>
        <input class="fi" type="file" id="societyFunctionImage" accept="image/*,application/pdf">
      </label>
      ${societyFunction.image_path ? `
        <div class="fl full" style="font-size:12px;color:var(--t3)">
          Current file: <button type="button" class="society-attachment-link" onclick='showSocietyAttachmentViewer(${JSON.stringify(String(societyFunction.image_path || ''))}, ${JSON.stringify(String(societyFunction.image_name || societyFunction.function_name || 'Function image'))})'>${escHtml(societyFunction.image_name || 'View file')}</button>
          <input type="hidden" id="societyFunctionExistingImagePath" value="${escHtml(societyFunction.image_path || '')}">
          <input type="hidden" id="societyFunctionExistingImageName" value="${escHtml(societyFunction.image_name || '')}">
        </div>` : `
        <input type="hidden" id="societyFunctionExistingImagePath" value="">
        <input type="hidden" id="societyFunctionExistingImageName" value="">`}
      <b class="sf-kicker">Card preview</b>
      <div class="sf-preview">
        <div class="sc-title"><div class="sc-date"><span id="sfDay"></span><small id="sfMonth"></small></div>
          <div><b id="sfName"></b><small id="sfStatus"></small></div></div>
        <div class="sf-line">Budget <strong id="sfBudget"></strong></div><div class="sc-track"></div>
      </div>
    </div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyFunction(${functionId || 'null'})">${functionId ? 'Update Function' : 'Create Function'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyFunction(functionId));
}

async function saveSocietyFunction(functionId = null) {
  const body = {
    bank_accounts: JSON.stringify(Array.from(document.querySelectorAll('#functionBanks input'), input => input.value.trim()).filter(Boolean)),
    function_name: document.getElementById('societyFunctionName')?.value?.trim() || '',
    function_date: document.getElementById('societyFunctionDate')?.value || todayStr(),
    estimated_budget: Number(document.getElementById('societyFunctionBudget')?.value || 0),
    status: document.getElementById('societyFunctionStatus')?.value || 'planned',
    notes: document.getElementById('societyFunctionNotes')?.value?.trim() || '',
    image_path: document.getElementById('societyFunctionExistingImagePath')?.value || '',
    image_name: document.getElementById('societyFunctionExistingImageName')?.value || '',
  };
  if (!body.function_name) { toast('Function name is required.', 'warning'); return; }
  const fd = new FormData();
  Object.entries(body).forEach(([key, value]) => fd.append(key, String(value ?? '')));
  const imageFile = document.getElementById('societyFunctionImage')?.files?.[0];
  if (imageFile) fd.append('attachment', imageFile);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/functions${functionId ? `/${Number(functionId)}` : ''}`, {
    method: functionId ? 'PUT' : 'POST',
    body: fd,
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.success) { toast(result?.error || 'Could not save function.', 'error'); return; }
  closeModal();
  toast(functionId ? 'Function updated' : 'Function created', 'success');
  await loadSocieties();
  _societyTab = 'functions';
  renderSocietiesPage();
}

async function deleteSocietyFunction(functionId) {
  if (!await confirmDialog('Delete this function and all its contributors and expenses?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete function.', 'error'); return; }
  toast('Function deleted', 'success');
  await loadSocieties();
}

async function downloadSocietyGeneratedFile(url, fallbackFileName) {
  const fileUrl = String(url || '').trim();
  if (!fileUrl) throw new Error('Missing download URL.');
  const response = await fetch(fileUrl, {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error('Could not download generated file.');
  }
  const contentDisposition = response.headers.get('content-disposition') || '';
  const fileNameMatch = contentDisposition.match(/filename\*?=(?:UTF-8''|\"?)([^\";]+)/i);
  const fileName = fileNameMatch?.[1]
    ? decodeURIComponent(fileNameMatch[1].replace(/\"/g, ''))
    : String(fallbackFileName || `download-${Date.now()}`);
  const blob = await response.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

async function downloadSocietyFunctionPdf(functionId) {
  if (!_selectedSocietyId || !_societyDetail?.society) return;
  const societyFunction = (_societyDetail?.functions || []).find((item) => String(item.id) === String(functionId));
  if (!societyFunction) { toast('Function not found.', 'warning'); return; }
  const result = await api('/api/pdf/render-file', {
    method: 'POST',
    body: {
      template: 'society',
      file_name: `society-function-${societyFunction.function_name || 'export'}`,
      theme: window.AppTheme?.current || undefined,
      payload: {
        action: 'function_detail',
        detail: _societyDetail,
        options: { function_id: Number(functionId) },
        prefs: {
          currency_code: _currentUser?.currency_code || 'INR',
          locale_code: _currentUser?.locale_code || 'en-IN',
          time_zone: _currentUser?.time_zone || null,
        },
      },
    },
  });
  const url = result?.absolute_url || result?.url || '';
  if (!url) { toast(result?.error || 'Could not generate function PDF.', 'error'); return; }
  try {
    await downloadSocietyGeneratedFile(url, `society-function-${societyFunction.function_name || 'export'}.pdf`);
  } catch (err) {
    toast(err?.message || 'Could not download function PDF.', 'error');
  }
}

async function downloadSocietyFunctionExcel(functionId) {
  if (!_selectedSocietyId) return;
  const societyFunction = (_societyDetail?.functions || []).find((item) => String(item.id) === String(functionId));
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/export-excel`, {
    method: 'POST',
    body: {},
  });
  const url = result?.absolute_url || result?.url || '';
  if (!url) { toast(result?.error || 'Could not generate function Excel.', 'error'); return; }
  try {
    await downloadSocietyGeneratedFile(url, `society-function-${societyFunction?.function_name || 'export'}.xlsx`);
  } catch (err) {
    toast(err?.message || 'Could not download function Excel.', 'error');
  }
}

function showSocietyFunctionExpenseModal(functionId, expenseId = null) {
  if (!_selectedSocietyId) return;
  const societyFunction = ((_societyDetail?.functions || []).find((item) => String(item.id) === String(functionId)) || {});
  const expense = expenseId ? ((societyFunction.expenses || []).find((item) => String(item.id) === String(expenseId)) || {}) : {};
  openSocietyForm('expense', expenseId ? 'Edit expense' : 'Add expense', [societyFunction.function_name, fmtDate(societyFunction.function_date)].join(' · '), `
    <div class="fg sf-payment">
      <label class="fl">Expense Date *<input class="fi" type="date" id="societyFunctionExpenseDate" value="${escHtml(normalizeInputDate(expense.expense_date) || todayStr())}"></label>
      <label class="fl">Amount *<input class="fi" type="number" step="0.01" min="0.01" id="societyFunctionExpenseAmount" value="${escHtml(String(expense.amount ?? ''))}"></label>
      <label class="fl full">Title *<input class="fi" id="societyFunctionExpenseTitle" value="${escHtml(expense.title || '')}" placeholder="e.g. Sound system"></label>
      <label class="fl full">Category<input class="fi" id="societyFunctionExpenseCategory" value="${escHtml(expense.category || '')}" placeholder="Choose below or enter a category"></label>
      ${societyBankSelect(societyFunction, expense, 'Paid from')}
      <label class="fl">Notes<textarea class="fi" rows="3" id="societyFunctionExpenseNotes" placeholder="Optional">${escHtml(expense.notes || '')}</textarea></label>
      <label class="fl">Bill / receipt
        <input class="fi" type="file" id="societyFunctionExpenseAttachment" accept="image/*,application/pdf">
      </label>
      ${expense.attachment_path ? `
        <div class="fl full" style="font-size:12px;color:var(--t3)">
          Current file: <button type="button" class="society-attachment-link" onclick='showSocietyAttachmentViewer(${JSON.stringify(String(expense.attachment_path || ''))}, ${JSON.stringify(String(expense.attachment_name || expense.title || 'Receipt'))})'>${escHtml(expense.attachment_name || 'View attachment')}</button>
          <input type="hidden" id="societyFunctionExpenseExistingPath" value="${escHtml(expense.attachment_path || '')}">
          <input type="hidden" id="societyFunctionExpenseExistingName" value="${escHtml(expense.attachment_name || '')}">
        </div>` : `
        <input type="hidden" id="societyFunctionExpenseExistingPath" value="">
        <input type="hidden" id="societyFunctionExpenseExistingName" value="">`}
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyFunctionExpense(${Number(functionId)}, ${expenseId || 'null'})">${expenseId ? 'Update Expense' : 'Add Expense'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyFunctionExpense(functionId, expenseId));
}

async function saveSocietyFunctionExpense(functionId, expenseId = null) {
  const body = {
    expense_date: document.getElementById('societyFunctionExpenseDate')?.value || todayStr(),
    title: document.getElementById('societyFunctionExpenseTitle')?.value?.trim() || '',
    category: document.getElementById('societyFunctionExpenseCategory')?.value?.trim() || '',
    amount: Number(document.getElementById('societyFunctionExpenseAmount')?.value || 0),
    bank_name: document.getElementById('functionEntryBank')?.value || '',
    notes: document.getElementById('societyFunctionExpenseNotes')?.value?.trim() || '',
    attachment_path: document.getElementById('societyFunctionExpenseExistingPath')?.value || '',
    attachment_name: document.getElementById('societyFunctionExpenseExistingName')?.value || '',
  };
  if (!body.title || !(body.amount > 0)) { toast('Expense title and amount are required.', 'warning'); return; }
  const fd = new FormData();
  Object.entries(body).forEach(([key, value]) => fd.append(key, String(value ?? '')));
  const attachmentFile = document.getElementById('societyFunctionExpenseAttachment')?.files?.[0];
  if (attachmentFile) fd.append('attachment', attachmentFile);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/expenses${expenseId ? `/${Number(expenseId)}` : ''}`, {
    method: expenseId ? 'PUT' : 'POST',
    body: fd,
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.success) { toast(result?.error || 'Could not save function expense.', 'error'); return; }
  closeModal();
  toast(expenseId ? 'Function expense updated' : 'Function expense added', 'success');
  await loadSocieties();
  _societyTab = 'functions';
  renderSocietiesPage();
}

async function deleteSocietyFunctionExpense(functionId, expenseId) {
  if (!await confirmDialog('Delete this function expense?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/expenses/${Number(expenseId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete function expense.', 'error'); return; }
  toast('Function expense deleted', 'success');
  await loadSocieties();
}

function showSocietyFunctionContributorModal(functionId, contributorId = null) {
  showSocietyFunctionContributorDropdownModal(functionId, contributorId);
}

function filterSocietyFunctionContributorMemberOptions(value) {
  const select = document.getElementById('societyFunctionContributorMember');
  if (!select) return;
  const needle = String(value || '').trim().toLowerCase();
  [...select.options].forEach((option, index) => {
    if (index === 0) {
      option.hidden = false;
      return;
    }
    const haystack = String(option.textContent || option.label || '').toLowerCase();
    option.hidden = !!needle && !haystack.includes(needle);
  });
  if (select.selectedOptions?.[0]?.hidden) {
    select.value = '';
  }
}

function showSocietyFunctionContributorDropdownModal(functionId, contributorId = null) {
  if (!_selectedSocietyId) return;
  const societyFunction = ((_societyDetail?.functions || []).find((item) => String(item.id) === String(functionId)) || {});
  const contributor = contributorId ? ((societyFunction.contributors || []).find((item) => String(item.id) === String(contributorId)) || {}) : {};
  const members = Array.isArray(_societyDetail?.members) ? _societyDetail.members : [];
  const isOutside = contributor.contributor_type === 'outside';
  const selectedMemberId = String(contributor.member_id || '');
  const memberOptions = members.map((member) => {
    const active = String(member.id) === selectedMemberId;
    const displayLabel = societyMemberDisplayLabel(member);
    const metaLabel = `${member.unit_label || '-'} - ${societyMemberPhoneDisplay(member)}`;
    const searchText = [displayLabel, member.unit_label || '', societyMemberPhoneDisplay(member)].join(' ').toLowerCase();
    return `
      <button
        type="button"
        class="society-function-contributor-dd-option"
        data-member-id="${Number(member.id)}"
        data-search="${escHtml(searchText)}"
        onclick="selectSocietyFunctionContributorDropdownMember(${Number(member.id)})"
        style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;width:100%;padding:10px 12px;border:none;border-bottom:1px solid var(--border-l);background:${active ? '#eef8f2' : '#fff'};text-align:left;cursor:pointer"
      >
        ${societyAvatar(member)}<div style="min-width:0;flex:1">
          <div class="society-function-contributor-dd-title" style="font-weight:800;color:${active ? 'var(--green)' : 'var(--t1)'}">${escHtml(displayLabel)}</div>
          <div style="font-size:12px;color:var(--t3);margin-top:4px">${escHtml(metaLabel)}</div>
        </div>
        <span class="society-function-contributor-dd-check" style="font-size:16px;color:var(--green);visibility:${active ? 'visible' : 'hidden'}">&#10003;</span>
      </button>`;
  }).join('');
  openSocietyForm('contributor', contributorId ? 'Edit contributor' : 'Add contributor', [societyFunction.function_name, fmtDate(societyFunction.function_date)].join(' · '), `
    <div class="fg">
      <label class="fl full">Contributor Type
        <select class="fi" id="societyFunctionContributorType" onchange="toggleSocietyFunctionContributorType(this.value)">
          <option value="member" ${!isOutside ? 'selected' : ''}>Society member</option>
          <option value="outside" ${isOutside ? 'selected' : ''}>Someone else</option>
        </select>
      </label>
      <div class="fl full" id="societyFunctionContributorOutsideFields" style="display:${isOutside ? 'flex' : 'none'}">
        <label class="fl">Name *<input class="fi" id="societyFunctionContributorOutsideName" maxlength="160" value="${escHtml(contributor.outside_name || '')}" placeholder="Outside person's name"></label>
        <label class="fl">Phone (optional)<input class="fi" type="tel" id="societyFunctionContributorOutsidePhone" maxlength="40" value="${escHtml(contributor.outside_phone || '')}"></label>
      </div>
      <input type="hidden" id="societyFunctionContributorMember" value="${escHtml(selectedMemberId)}">
      <div class="fl full" id="societyFunctionContributorMemberFields" style="display:${isOutside ? 'none' : 'flex'}">
        <div style="border:1px solid var(--border-l);border-radius:14px;background:#fff;overflow:hidden">
          <div class="sf-line sf-search"><small id="sfFound">${members.length} found</small>
            <input class="fi" id="societyFunctionContributorDropdownSearch" placeholder="Search name, house number or mobile" oninput="filterSocietyFunctionContributorDropdownMembers(this.value)" style="margin:0">
          </div>
          <div id="societyFunctionContributorDropdownOptions" style="max-height:240px;overflow:auto">${memberOptions || '<div style="padding:12px;color:var(--t3)">No members available.</div>'}</div>
        </div>
      </div>
      <div class="fg sf-payment sf-box full">
      <label class="fl">Contribution Date<input class="fi" type="date" id="societyFunctionContributorDate" value="${escHtml(normalizeInputDate(contributor.contributed_on) || todayStr())}"></label>
      <label class="fl">Amount *<input class="fi" type="number" step="0.01" min="0.01" id="societyFunctionContributorAmount" value="${escHtml(String(contributor.amount ?? ''))}"></label>
      ${societyBankSelect(societyFunction, contributor, 'Received in')}
      </div>
      <label class="fl full">Notes<textarea class="fi" rows="3" id="societyFunctionContributorNotes" placeholder="Optional notes">${escHtml(contributor.notes || '')}</textarea></label>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyFunctionContributor(${Number(functionId)}, ${contributorId || 'null'})">${contributorId ? 'Update Contributor' : 'Add Contributor'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyFunctionContributor(functionId, contributorId));
}

function toggleSocietyFunctionContributorType(value) {
  document.getElementById('societyFunctionContributorOutsideFields').style.display = value === 'outside' ? 'flex' : 'none';
  document.getElementById('societyFunctionContributorMemberFields').style.display = value === 'outside' ? 'none' : 'flex';
}

function selectSocietyFunctionContributorDropdownMember(memberId) {
  const input = document.getElementById('societyFunctionContributorMember');
  if (input) input.value = String(memberId || '');
  document.querySelectorAll('.society-function-contributor-dd-option').forEach((row) => {
    const active = String(row.getAttribute('data-member-id') || '') === String(memberId || '');
    row.style.background = active ? '#eef8f2' : '#fff';
    const title = row.querySelector('.society-function-contributor-dd-title');
    if (title) title.style.color = active ? 'var(--green)' : 'var(--t1)';
    const check = row.querySelector('.society-function-contributor-dd-check');
    if (check) check.style.visibility = active ? 'visible' : 'hidden';
  });
}

function filterSocietyFunctionContributorDropdownMembers(value) {
  const needle = String(value || '').trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll('.society-function-contributor-dd-option').forEach((row) => {
    const haystack = String(row.getAttribute('data-search') || '').toLowerCase();
    const show = !needle || haystack.includes(needle);
    row.style.display = show ? 'flex' : 'none';
    if (show) visible += 1;
  });
  document.getElementById('sfFound').textContent = visible + ' found';
  const wrap = document.getElementById('societyFunctionContributorDropdownOptions');
  if (!wrap) return;
  let empty = document.getElementById('societyFunctionContributorDropdownEmpty');
  if (!visible) {
    if (!empty) {
      empty = document.createElement('div');
      empty.id = 'societyFunctionContributorDropdownEmpty';
      empty.style.padding = '12px';
      empty.style.color = 'var(--t3)';
      empty.textContent = 'No members match this search.';
      wrap.appendChild(empty);
    }
  } else if (empty) {
    empty.remove();
  }
}
async function saveSocietyFunctionContributor(functionId, contributorId = null) {
  const outside = document.getElementById('societyFunctionContributorType')?.value === 'outside';
  const body = {
    contributor_type: outside ? 'outside' : 'member',
    outside_name: outside ? document.getElementById('societyFunctionContributorOutsideName')?.value?.trim() || '' : null,
    outside_phone: outside ? document.getElementById('societyFunctionContributorOutsidePhone')?.value?.trim() || '' : null,
    member_id: outside ? null : Number(document.getElementById('societyFunctionContributorMember')?.value || 0),
    contributed_on: document.getElementById('societyFunctionContributorDate')?.value || '',
    amount: Number(document.getElementById('societyFunctionContributorAmount')?.value || 0),
    bank_name: document.getElementById('functionEntryBank')?.value || '',
    notes: document.getElementById('societyFunctionContributorNotes')?.value?.trim() || '',
  };
  if ((outside ? !body.outside_name : !(body.member_id > 0)) || !(body.amount > 0)) { toast('Contributor name or member, and amount are required.', 'warning'); return; }
  const result = contributorId
    ? await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/contributors/${Number(contributorId)}`, { method: 'PUT', body })
    : await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/contributors`, { method: 'POST', body });
  if (!result?.success) { toast(result?.error || 'Could not save contributor.', 'error'); return; }
  closeModal();
  toast(contributorId ? 'Contributor updated' : 'Contributor added', 'success');
  await loadSocieties();
  _societyTab = 'functions';
  renderSocietiesPage();
}

async function deleteSocietyFunctionContributor(functionId, contributorId) {
  if (!await confirmDialog('Delete this contributor entry?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/functions/${Number(functionId)}/contributors/${Number(contributorId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete contributor.', 'error'); return; }
  toast('Contributor deleted', 'success');
  await loadSocieties();
}

function showSocietyMemberLedgerModal(memberId, settlementId = null) {
  if (!_selectedSocietyId) return;
  const members = Array.isArray(_societyDetail?.members) ? _societyDetail.members : [];
  if (!members.length) return;
  const member = members.find((item) => String(item.id) === String(memberId)) || members[0];
  const balances = Array.isArray(_societyDetail?.member_balances) ? _societyDetail.member_balances : [];
  const balanceRow = balances.find((item) => String(item.member_id) === String(member.id)) || {
    amount: 0,
    settled_amount: 0,
    remaining_amount: 0,
    expense_count: 0,
    settlements: [],
  };
  const settlement = settlementId
    ? (Array.isArray(balanceRow.settlements) ? balanceRow.settlements : []).find((item) => String(item.id) === String(settlementId)) || null
    : null;
  const memberOptions = members.map((item) => `<option value="${Number(item.id)}" ${String(item.id) === String(member.id) ? 'selected' : ''}>${escHtml(societyMemberDisplayLabel(item))} · ${escHtml(item.unit_label || '-')}</option>`).join('');
  const methodValue = String(settlement?.method || 'cash').trim().toLowerCase() || 'cash';
  const methodLabel = (value) => ({
    cash: 'Cash',
    monthly_contribution: 'Monthly Contribution',
    bank_transfer: 'Bank Transfer',
    cheque: 'Cheque',
    adjustment: 'Adjustment',
    other: 'Other',
  }[String(value || '').trim().toLowerCase()] || 'Other');
  const settlementsHtml = (Array.isArray(balanceRow.settlements) ? balanceRow.settlements : []).length ? balanceRow.settlements.map((item) => `
    <tr>
      <td>${escHtml(fmtDate(item.settlement_date || ''))}</td>
      <td><strong>${escHtml(methodLabel(item.method))}</strong>${item.notes ? `<div style="font-size:11px;color:var(--t3);margin-top:4px">${escHtml(item.notes)}</div>` : ''}</td>
      <td style="text-align:right;font-weight:900;color:var(--green)">${fmtCur(item.amount || 0)}</td>
      <td style="white-space:nowrap">
        <button class="trip-icon-btn" title="Edit Settlement" aria-label="Edit Settlement" onclick="showSocietyMemberLedgerModal(${Number(member.id)}, ${Number(item.id)})"><span class="trip-icon-btn-glyph">&#9998;</span></button>
        <button class="trip-icon-btn danger" title="Delete Settlement" aria-label="Delete Settlement" onclick="deleteSocietyMemberBalanceSettlement(${Number(item.id)})"><span class="trip-icon-btn-glyph">&#128465;</span></button>
      </td>
    </tr>`).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--t3)">No settlements recorded yet.</td></tr>';
  openSocietyForm('ledger', settlement ? 'Edit settlement' : 'Member ledger', societyMemberDisplayLabel(member), `
    <div class="fg">
      <label class="fl full">Member
        <select class="fi" id="societySettlementMember">${memberOptions}</select>
      </label>
      <label class="fl">Settlement Date
        <input class="fi" type="date" id="societySettlementDate" value="${escHtml(normalizeInputDate(settlement?.settlement_date) || todayStr())}">
      </label>
      <label class="fl">Amount *
        <input class="fi" type="number" step="0.01" min="0.01" id="societySettlementAmount" value="${escHtml(String(settlement?.amount ?? balanceRow.remaining_amount ?? 0))}">
      </label>
      <label class="fl full">Settlement Method
        <select class="fi" id="societySettlementMethod">
          <option value="cash" ${methodValue === 'cash' ? 'selected' : ''}>Cash</option>
          <option value="monthly_contribution" ${methodValue === 'monthly_contribution' ? 'selected' : ''}>Monthly Contribution</option>
          <option value="bank_transfer" ${methodValue === 'bank_transfer' ? 'selected' : ''}>Bank Transfer</option>
          <option value="cheque" ${methodValue === 'cheque' ? 'selected' : ''}>Cheque</option>
          <option value="adjustment" ${methodValue === 'adjustment' ? 'selected' : ''}>Adjustment</option>
          <option value="other" ${methodValue === 'other' ? 'selected' : ''}>Other</option>
        </select>
      </label>
      <label class="fl full">Notes<textarea class="fi" rows="3" id="societySettlementNotes" placeholder="Optional note">${escHtml(settlement?.notes || '')}</textarea></label>
      <div class="card" style="grid-column:1/-1;padding:14px 16px;background:#f8fbf9">
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px">
          <div><div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--t3);font-weight:800">Gross Owed</div><div style="font-size:18px;font-weight:900;color:var(--green);margin-top:4px">${fmtCur(balanceRow.amount || 0)}</div></div>
          <div><div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--t3);font-weight:800">Settled</div><div style="font-size:18px;font-weight:900;color:var(--t1);margin-top:4px">${fmtCur(balanceRow.settled_amount || 0)}</div></div>
          <div><div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--t3);font-weight:800">Remaining</div><div style="font-size:18px;font-weight:900;color:${Number(balanceRow.remaining_amount || 0) > 0 ? 'var(--red)' : 'var(--green)'};margin-top:4px">${fmtCur(balanceRow.remaining_amount || 0)}</div></div>
        </div>
      </div>
      <div class="fl full">
        <div style="font-size:12px;font-weight:800;color:var(--t2);margin-bottom:8px">Settlement History</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Method / Notes</th><th style="text-align:right">Amount</th><th>Action</th></tr></thead>
            <tbody>${settlementsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyMemberBalanceSettlement(${settlement ? Number(settlement.id) : 'null'})">${settlement ? 'Update Settlement' : 'Save Settlement'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyMemberBalanceSettlement(settlement ? Number(settlement.id) : null));
}

async function saveSocietyMemberBalanceSettlement(settlementId = null) {
  const memberId = Number(document.getElementById('societySettlementMember')?.value || 0);
  const settlementDate = document.getElementById('societySettlementDate')?.value || todayStr();
  const amount = Number(document.getElementById('societySettlementAmount')?.value || 0);
  const method = document.getElementById('societySettlementMethod')?.value || 'cash';
  const notes = document.getElementById('societySettlementNotes')?.value?.trim() || '';
  const body = { member_id: memberId, settlement_date: settlementDate, amount, method, notes };
  const endpoint = settlementId
    ? `/api/societies/${Number(_selectedSocietyId)}/member-balance-settlements/${Number(settlementId)}`
    : `/api/societies/${Number(_selectedSocietyId)}/member-balance-settlements`;
  const result = await api(endpoint, { method: settlementId ? 'PUT' : 'POST', body });
  if (!result?.success) { toast(result?.error || 'Could not save settlement.', 'error'); return; }
  closeModal();
  toast(settlementId ? 'Settlement updated' : 'Settlement saved', 'success');
  await loadSocieties();
}

async function deleteSocietyMemberBalanceSettlement(settlementId) {
  if (!await confirmDialog('Delete this settlement entry?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/member-balance-settlements/${Number(settlementId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete settlement.', 'error'); return; }
  toast('Settlement deleted', 'success');
  await loadSocieties();
}

  function showSocietyElectionModal(electionId = null) {
    if (!_selectedSocietyId) return;
    const election = electionId ? (((_societyDetail?.elections || []).find((item) => String(item.id) === String(electionId))) || {}) : {};
    const electionDateValue = (value) => {
      if (!value) return '';
      if (typeof value === 'string') {
        const raw = value.trim();
        if (!raw) return '';
        return dateOnlyFromValue(raw) || raw.slice(0, 10);
      }
      return dateOnlyFromValue(value);
    };
    const members = Array.isArray(_societyDetail?.members) ? _societyDetail.members : [];
    const candidateOptions = members.map((member) => {
      const checked = Array.isArray(election.candidates) && election.candidates.some((candidate) => String(candidate.member_id) === String(member.id));
    return `
      <label class="sf-candidate" data-inactive="${member.is_active === false}">${societyAvatar(member)}
        <input type="checkbox" class="society-election-candidate" value="${Number(member.id)}" ${checked ? 'checked' : ''} style="margin-top:4px">
        <div>
          <div style="font-weight:800;color:var(--t1)">${escHtml(societyMemberDisplayLabel(member))}</div>
          <div style="font-size:12px;color:var(--t3)">${escHtml(member.unit_label || '-')}${societyMemberPhoneList(member).length ? ` · ${escHtml(societyMemberPhoneDisplay(member))}` : ''}</div>
        </div>
      </label>`;
  }).join('');
  openSocietyForm('election', electionId ? 'Edit election' : 'New election', 'Set voting dates and choose candidates', `
    <div class="sf-split"><div class="fg">
      <label class="fl full">Election Title *<input class="fi" id="societyElectionTitle" value="${escHtml(election.title || 'Secretary Election')}" placeholder="e.g. Secretary Election"></label>
      <label class="fl full">Description<textarea class="fi" rows="3" id="societyElectionDescription" placeholder="Optional description">${escHtml(election.description || '')}</textarea></label>
      <b class="full">Voting window</b>
      <label class="fl">Opens On<input class="fi" id="societyElectionOpen" type="date" value="${escHtml(electionDateValue(election.opens_on))}"></label>
      <label class="fl">Closes On<input class="fi" id="societyElectionClose" type="date" value="${escHtml(electionDateValue(election.closes_on))}"></label>
      <div class="sf-presets full">Quick ${[[3,'3 days'],[7,'1 week'],[14,'2 weeks']].map(([days,label]) => `<button type="button" data-days="${days}">${label}</button>`).join('')}</div>
      <label class="fl full" style="display:flex;align-items:center;gap:10px;padding-top:4px">
        <input type="checkbox" id="societyElectionShowInPortal" ${electionId ? (election.show_in_portal !== false ? 'checked' : '') : 'checked'}>
        <span>Show this election in portal/mobile</span>
      </label>
      </div>
      <div class="sf-side">
        <div class="sf-line"><b>Candidates</b><small id="sfSelected"></small></div>
        <div class="sf-box">
          <div class="sf-line sf-search">
            <input class="fi" type="search" placeholder="Search name or unit" id="sfCandidateQuery">
            <label><input type="checkbox" id="sfHideInactive" checked> Hide inactive</label>
          </div>
          <div class="sf-list">${candidateOptions || 'Add members first.'}</div>
        </div>
      </div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="saveSocietyElection(${electionId || 'null'})">${electionId ? 'Update Election' : 'Create Election'}</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
  bindModalSubmit(() => saveSocietyElection(electionId));
}

async function saveSocietyElection(electionId = null) {
  if (!_selectedSocietyId) return;
  const body = {
    title: document.getElementById('societyElectionTitle')?.value?.trim() || '',
    description: document.getElementById('societyElectionDescription')?.value?.trim() || '',
    opens_on: document.getElementById('societyElectionOpen')?.value || '',
    closes_on: document.getElementById('societyElectionClose')?.value || '',
    show_in_portal: document.getElementById('societyElectionShowInPortal')?.checked !== false,
    candidate_member_ids: [...document.querySelectorAll('.society-election-candidate:checked')].map((input) => Number(input.value)).filter((value) => Number.isFinite(value) && value > 0),
  };
  if (!body.title) { toast('Election title is required', 'warning'); return; }
  if (body.opens_on && body.closes_on && body.closes_on < body.opens_on) { toast('Closing date must be on or after opening date', 'warning'); return; }
  const result = electionId
    ? await api(`/api/societies/${Number(_selectedSocietyId)}/elections/${Number(electionId)}`, { method: 'PUT', body })
    : await api(`/api/societies/${Number(_selectedSocietyId)}/elections`, { method: 'POST', body });
  if (!result?.success) { toast(result?.error || 'Could not save election.', 'error'); return; }
  closeModal();
  toast(electionId ? 'Election updated' : 'Election created', 'success');
  await loadSocieties();
}

async function deleteSocietyElection(electionId) {
  if (!await confirmDialog('Delete this election?')) return;
  const result = await api(`/api/societies/${Number(_selectedSocietyId)}/elections/${Number(electionId)}`, { method: 'DELETE' });
  if (!result?.success) { toast(result?.error || 'Could not delete election.', 'error'); return; }
  toast('Election deleted', 'success');
  await loadSocieties();
}

function toggleSocietyCustomExpenseMonths() {
  const scope = document.getElementById('societyPdfExpenseScope')?.value || 'current';
  const wrap = document.getElementById('societyPdfExpenseMonthsWrap');
  if (wrap) wrap.style.display = scope === 'selected' ? 'block' : 'none';
}

function showSocietyCustomPdfModal() {
  if (!_societyDetail?.society) return;
  const months = _societyDetail.matrix_months || [];
  const monthChecks = months.map((monthKey) => `
    <label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:10px;background:#fff">
      <input type="checkbox" class="society-pdf-matrix-month" value="${escHtml(monthKey)}" checked>
      <span style="font-size:13px;color:var(--t2)">${escHtml(societyMonthLabel(monthKey))}</span>
    </label>`).join('');
  const expenseMonthChecks = months.map((monthKey) => `
    <label style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:10px;background:#fff">
      <input type="checkbox" class="society-pdf-expense-month" value="${escHtml(monthKey)}" checked>
      <span style="font-size:13px;color:var(--t2)">${escHtml(societyMonthLabel(monthKey))}</span>
    </label>`).join('');
  openSocietyForm('pdf', 'Custom society PDF', _societyDetail.society.name + ' · Pick what goes in', `
    <div class="fg">
      <b class="full">Include</b>
      <div class="sf-include full">
        <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
          <input type="checkbox" id="societyPdfIncludeSummary" checked>
          <span>Summary</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
          <input type="checkbox" id="societyPdfIncludeReport" checked>
          <span>Report</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
          <input type="checkbox" id="societyPdfIncludeMatrix" checked>
          <span>Matrix</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
          <input type="checkbox" id="societyPdfIncludeExpenses" checked>
          <span>Expenses</span>
        </label>
      </div>
      <label class="fl full">Active members to show
        <select class="fi" id="societyPdfMemberScope">
          <option value="all">All active members</option>
          <option value="paid">Paid members only</option>
          <option value="unpaid">Not paid members only</option>
        </select>
      </label>
      <div class="fl full sf-box">
        <div class="sf-line">
          <b>Matrix months · <span id="sfMonthCount"></span></b>
          <div class="sf-presets">
            <button type="button" data-period="all">All</button><button type="button" data-period="recent">Last 6</button>
            <button type="button" data-period="${new Date().getFullYear()}">This year</button><button type="button" data-period="none">Clear</button>
          </div>
        </div>
        <div class="sf-months">${monthChecks || 'No months available.'}</div>
      </div>
      <div class="fl full" style="font-size:12px;color:var(--t3)">Only active members are listed. Totals include active and inactive members.</div>
      <label class="fl full">Expenses to show
        <select class="fi" id="societyPdfExpenseScope" onchange="toggleSocietyCustomExpenseMonths()">
          <option value="current">This month</option>
          <option value="matrix">Same as matrix</option>
          <option value="all">All time</option>
          <option value="selected">Selected months</option>
        </select>
      </label>
      <div class="fl full" id="societyPdfExpenseMonthsWrap" style="display:none">
        <div style="font-size:12px;font-weight:700;color:var(--t2);margin-bottom:8px">Expense months to show</div>
        <div class="sf-months">${expenseMonthChecks || 'No months available.'}</div>
      </div>
      <div class="full" id="sfPdfPreview"></div>
    </div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-p" onclick="downloadSocietyCustomPdfFromModal()">Generate PDF</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

function downloadSocietyCustomPdfFromModal() {
  const matrixMonths = [...document.querySelectorAll('.society-pdf-matrix-month:checked')].map((input) => input.value);
  const expenseMonths = [...document.querySelectorAll('.society-pdf-expense-month:checked')].map((input) => input.value);
  const options = {
    include_summary: !!document.getElementById('societyPdfIncludeSummary')?.checked,
    include_report: !!document.getElementById('societyPdfIncludeReport')?.checked,
    include_matrix: !!document.getElementById('societyPdfIncludeMatrix')?.checked,
    include_expenses: !!document.getElementById('societyPdfIncludeExpenses')?.checked,
    member_scope: document.getElementById('societyPdfMemberScope')?.value || 'all',
    matrix_months: matrixMonths,
    expense_scope: document.getElementById('societyPdfExpenseScope')?.value || 'current',
    expense_months: expenseMonths,
  };
  if (options.expense_scope === 'matrix') {
    options.expense_scope = 'selected';
    options.expense_months = matrixMonths;
  }
  if (!options.include_summary && !options.include_report && !options.include_matrix && !options.include_expenses) {
    toast('Select at least one section for the PDF.', 'warning');
    return;
  }
  downloadSocietyCustomPdf(options);
  closeModal();
}

function showSocietyExcelImportModal(mode = 'members') {
  if (!_selectedSocietyId) return;
  const importMode = String(mode || 'members').toLowerCase() === 'expenses' ? 'expenses' : 'members';
  openSocietyForm('import', importMode === 'expenses' ? 'Import society expenses' : 'Import members', 'Choose a spreadsheet and preview its rows', `
    <div class="fg">
      <label class="fl full">File (.xlsx / .xls / .ods)
        <input type="file" accept=".xlsx,.xls,.ods" id="societyImportFile" class="fi">
      </label>
      <label class="fl">Password (optional)
        <input type="password" id="societyImportPassword" class="fi" placeholder="Leave blank if none" autocomplete="new-password">
      </label>
      ${importMode === 'members' ? `
        <label class="fl">Year for month headers without year
          <input type="number" id="societyImportBaseYear" class="fi" min="2000" max="2100" value="${escHtml(String(Number(String(_societyMonth || '').slice(0, 4)) || new Date().getFullYear()))}">
        </label>` : `
        <div class="fl">
          <div style="font-size:12px;color:var(--t3);line-height:1.6;padding-top:8px">Expected headers: <b>Date</b>, <b>Comments</b>, <b>Paid</b>.</div>
        </div>`}
    </div>
    <div style="font-size:12px;color:var(--t3);margin-top:8px">${importMode === 'members'
      ? 'Expected columns: <b>Type</b>, <b>H. NO.</b>, <b>phone num</b>, <b>Name</b>, followed by month columns like <b>Sep-24</b>, <b>Oct-24</b>, <b>Jan-25</b>. If your month headers do not include years, set the first visible month year above.'
      : 'The importer will read one expense per row and create society expenses using the row date as the expense month.'}</div>
    <input type="hidden" id="societyImportMode" value="${escHtml(importMode)}">
    <div id="societyImportSheetArea" style="margin-top:14px"></div>
    <div id="societyImportPreview" style="margin-top:14px"></div>
    <div class="fa" style="margin-top:16px">
      <button class="btn btn-s" onclick="loadSocietyImportSheets()">Read File</button>
      <button class="btn btn-g" onclick="closeModal()">Cancel</button>
    </div>`);
}

function getSelectedSocietyImportSheet() {
  return [...document.querySelectorAll('.society-import-sheet-cb:checked')].map((checkbox) => checkbox.value)[0] || '';
}

async function loadSocietyImportSheets() {
  const file = document.getElementById('societyImportFile')?.files?.[0];
  if (!file) { toast('Please choose an excel file first.', 'warning'); return; }
  const password = document.getElementById('societyImportPassword')?.value || '';
  const area = document.getElementById('societyImportSheetArea');
  const preview = document.getElementById('societyImportPreview');
  if (area) area.innerHTML = `<div style="color:var(--t3);font-size:13px">Reading file...</div>`;
  if (preview) preview.innerHTML = '';
  const fd = new FormData();
  fd.append('file', file);
  fd.append('password', password);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/import-excel/sheets`, { method: 'POST', body: fd });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.error) {
    if (area) area.innerHTML = `<div style="color:var(--red);font-size:13px">${escHtml(data?.error || 'Could not read file.')}</div>`;
    return;
  }
  const sheets = Array.isArray(data?.sheets) ? data.sheets : [];
  if (!sheets.length) {
    if (area) area.innerHTML = `<div style="color:var(--amber);font-size:13px">No sheets found in this file.</div>`;
    return;
  }
  if (area) area.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="font-size:12px;color:var(--t3)">Choose the society sheet to preview and import.</div>
      <button class="btn btn-s btn-sm" onclick="previewSocietyExcelImport()">Preview Import</button>
    </div>
    <div style="display:grid;gap:8px;margin-top:10px">
      ${sheets.map((sheet, index) => `
        <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:#fff">
          <input type="radio" name="societyImportSheet" class="society-import-sheet-cb" value="${escHtml(sheet)}" ${index === 0 ? 'checked' : ''}>
          <span style="font-weight:700;color:var(--t2)">${escHtml(sheet)}</span>
        </label>`).join('')}
    </div>`;
}

async function previewSocietyExcelImport() {
  const file = document.getElementById('societyImportFile')?.files?.[0];
  if (!file) { toast('Please choose an excel file first.', 'warning'); return; }
  const sheet = getSelectedSocietyImportSheet();
  if (!sheet) { toast('Please choose a sheet first.', 'warning'); return; }
  const mode = document.getElementById('societyImportMode')?.value || 'members';
  const password = document.getElementById('societyImportPassword')?.value || '';
  const baseYear = document.getElementById('societyImportBaseYear')?.value || '';
  const preview = document.getElementById('societyImportPreview');
  if (preview) preview.innerHTML = `<div style="color:var(--t3);font-size:13px">Loading preview...</div>`;
  const fd = new FormData();
  fd.append('file', file);
  fd.append('password', password);
  fd.append('sheet', sheet);
  fd.append('mode', mode);
  fd.append('base_year', baseYear);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/import-excel/preview`, { method: 'POST', body: fd });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.error) {
    if (preview) preview.innerHTML = `<div style="color:var(--red);font-size:13px">${escHtml(data?.error || 'Could not preview import.')}</div>`;
    return;
  }
  if (String(data.mode || mode) === 'expenses') {
    const expenseRows = (data.preview || []).map((expense) => `
      <tr>
        <td>${fmtDate(expense.expense_date)}</td>
        <td style="font-weight:700;color:var(--t1)">${escHtml(expense.title || '-')}</td>
        <td style="text-align:right;color:var(--red);font-weight:800">${fmtCur(expense.amount || 0)}</td>
        <td>${escHtml(expense.month_key || '-')}</td>
      </tr>`).join('');
    if (preview) preview.innerHTML = `
      <div class="card" style="padding:16px">
        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">
          <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Sheet</div><div style="font-weight:800;color:var(--t1)">${escHtml(data.sheet || sheet)}</div></div>
          <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Expenses</div><div style="font-weight:800;color:var(--t1)">${Number(data.expense_count || 0)}</div></div>
          <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Total Amount</div><div style="font-weight:800;color:var(--red)">${fmtCur(data.total_amount || 0)}</div></div>
          <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Skipped Rows</div><div style="font-weight:800;color:var(--amber)">${Number(data.skipped_rows || 0)}</div></div>
        </div>
        <div class="table-wrap" style="margin-top:14px">
          <table>
            <thead><tr><th>Date</th><th>Comments</th><th style="text-align:right">Paid</th><th>Month</th></tr></thead>
            <tbody>${expenseRows || '<tr><td colspan="4" style="text-align:center;color:var(--t3)">No valid expenses found.</td></tr>'}</tbody>
          </table>
        </div>
        <div class="fa" style="margin-top:16px">
          <button class="btn btn-p" onclick="doSocietyExcelImport()">Import Expenses</button>
        </div>
      </div>`;
    return;
  }
  const monthPills = (data.month_columns || []).map((month) => `<span class="badge" style="background:#edf8f1;color:var(--green)">${escHtml(month)}</span>`).join(' ');
  const rowsHtml = (data.preview || []).map((member) => `
    <tr>
      <td>${escHtml(member.property_type === 'shop' ? 'Shop' : 'Home')}</td>
      <td>${escHtml(member.unit_label || '-')}</td>
      <td>${escHtml((Array.isArray(member.phone_numbers) && member.phone_numbers.length ? member.phone_numbers.join(', ') : member.phone_number) || '-')}</td>
      <td style="font-weight:700;color:var(--t1)">${escHtml(member.member_name || '-')}</td>
      <td style="text-align:right">${fmtCur(member.monthly_due || 0)}</td>
      <td>${(member.contributions || []).map((entry) => `<span class="badge" style="background:#f4f8ff;color:#3a5ca8;margin:0 6px 6px 0">${escHtml(entry.month_key)}: ${fmtCur(entry.amount || 0)}</span>`).join('') || '<span style="color:var(--t3)">No payments</span>'}</td>
    </tr>`).join('');
  if (preview) preview.innerHTML = `
    <div class="card" style="padding:16px">
      <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px">
        <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Sheet</div><div style="font-weight:800;color:var(--t1)">${escHtml(data.sheet || sheet)}</div></div>
        <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Members</div><div style="font-weight:800;color:var(--t1)">${Number(data.member_count || 0)}</div></div>
        <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Payments</div><div style="font-weight:800;color:var(--green)">${Number(data.contribution_count || 0)}</div></div>
        <div><div style="font-size:11px;color:var(--t3);text-transform:uppercase">Skipped Rows</div><div style="font-weight:800;color:var(--red)">${Number(data.skipped_rows || 0)}</div></div>
      </div>
      <div style="margin-top:12px;font-size:12px;color:var(--t3)">Detected months</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${monthPills || '<span style="color:var(--t3)">No month columns detected</span>'}</div>
      <div class="table-wrap" style="margin-top:14px">
        <table>
          <thead><tr><th>Type</th><th>Unit</th><th>Phone</th><th>Name</th><th style="text-align:right">Monthly Due</th><th>Imported Months</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="6" style="text-align:center;color:var(--t3)">No valid rows found.</td></tr>'}</tbody>
        </table>
      </div>
      <div class="fa" style="margin-top:16px">
        <button class="btn btn-p" onclick="doSocietyExcelImport()">Import Excel</button>
      </div>
    </div>`;
}

async function doSocietyExcelImport() {
  const file = document.getElementById('societyImportFile')?.files?.[0];
  if (!file) { toast('Please choose an excel file first.', 'warning'); return; }
  const sheet = getSelectedSocietyImportSheet();
  if (!sheet) { toast('Please choose a sheet first.', 'warning'); return; }
  const mode = document.getElementById('societyImportMode')?.value || 'members';
  const password = document.getElementById('societyImportPassword')?.value || '';
  const baseYear = document.getElementById('societyImportBaseYear')?.value || '';
  const fd = new FormData();
  fd.append('file', file);
  fd.append('password', password);
  fd.append('sheet', sheet);
  fd.append('mode', mode);
  fd.append('base_year', baseYear);
  const response = await fetch(`/api/societies/${Number(_selectedSocietyId)}/import-excel`, { method: 'POST', body: fd });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.error) { toast(data?.error || 'Could not import society excel.', 'error'); return; }
  closeModal();
  if (String(mode) === 'expenses') {
    toast(`Imported ${Number(data.expenses_imported || 0)} society expenses.`, 'success');
  } else {
    toast(`Imported ${Number(data.members_added || 0)} new members, updated ${Number(data.members_updated || 0)} members, and saved ${Number(data.contributions_imported || 0)} payments.`, 'success');
  }
  await loadSocieties();
}
