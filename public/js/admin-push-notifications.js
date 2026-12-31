(function () {
  if (!window) return;

  const state = window.__adminPushState = window.__adminPushState || {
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
    savingCampaign: false,
  };

  function esc(value) {
    return typeof escHtml === 'function' ? escHtml(value == null ? '' : String(value)) : String(value || '');
  }

  function fmtAdminDate(value) {
    return value ? (typeof fmtDate === 'function' ? fmtDate(value) : String(value)) : '-';
  }

  function getUserPushDebug(user = {}) {
    const deviceCount = Number(user.push_device_count || 0);
    const mobileSessionCount = Number(user.mobile_session_count || 0);
    if (deviceCount > 0) {
      return {
        tone: 'green',
        label: `Push active${user.push_last_seen_at ? ` - last seen ${fmtAdminDate(user.push_last_seen_at)}` : ''}`,
      };
    }
    if (mobileSessionCount > 0) {
      const deviceLabel = user.mobile_last_device_name || user.mobile_last_platform || 'mobile app';
      return {
        tone: 'amber',
        label: `Mobile session found on ${deviceLabel}${user.mobile_last_seen_at ? ` - last seen ${fmtAdminDate(user.mobile_last_seen_at)}` : ''} - no active push token`,
      };
    }
    return {
      tone: 'slate',
      label: 'No active mobile session or push token found',
    };
  }

  function chip(status) {
    const normalized = String(status || 'draft').toLowerCase();
    const map = {
      draft: ['#eef2ff', '#4f46e5', 'Draft'],
      queued: ['#ecfeff', '#0f766e', 'Queued'],
      scheduled: ['#fef3c7', '#b45309', 'Scheduled'],
      processing: ['#dbeafe', '#1d4ed8', 'Processing'],
      completed: ['#dcfce7', '#15803d', 'Completed'],
      sent: ['#dcfce7', '#15803d', 'Sent'],
      failed: ['#fee2e2', '#b91c1c', 'Failed'],
      cancelled: ['#f3f4f6', '#6b7280', 'Cancelled'],
      pending: ['#fff7ed', '#c2410c', 'Pending'],
    };
    const current = map[normalized] || map.draft;
    return `<span class="adm-chip sm" style="background:${current[0]};color:${current[1]}">${esc(current[2])}</span>`;
  }

  function getDeviceSessionDebug(device = {}) {
    const mobileSessionCount = Number(device.mobile_session_count || 0);
    if (mobileSessionCount > 0) {
      const deviceLabel = device.mobile_last_device_name || device.mobile_last_platform || device.device_name || device.platform || 'mobile app';
      const ipSuffix = device.mobile_last_ip_address ? ` - IP ${device.mobile_last_ip_address}` : '';
      return {
        tone: 'green',
        label: `Latest app session on ${deviceLabel}${device.mobile_last_seen_at ? ` - last seen ${fmtAdminDate(device.mobile_last_seen_at)}` : ''}${ipSuffix}`,
      };
    }
    return {
      tone: 'slate',
      label: 'No active mobile session record found for this user',
    };
  }

  async function fetchJson(url) {
    const result = await api(url);
    if (result?.error) throw new Error(result.error);
    return result;
  }

  async function fetchWithBody(url, method, body) {
    const result = await api(url, { method, body });
    if (result?.error) throw new Error(result.error);
    return result;
  }

  function campaignStatusOptions() {
    return ['all', 'draft', 'queued', 'scheduled', 'processing', 'completed', 'failed', 'cancelled'];
  }

  function templateTypeOptions() {
    return ['general', 'billing', 'reminder', 'announcement', 'promotion', 'system'];
  }

  function titleCase(value) {
    return String(value || '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (match) => match.toUpperCase());
  }

  function campaignMetaPill(label, value, tone = 'default') {
    return `
      <div class="admin-push-meta-pill tone-${esc(tone)}">
        <span class="admin-push-meta-pill-label">${esc(label)}</span>
        <strong>${esc(value)}</strong>
      </div>`;
  }

  const S = "window.__adminPushState";
  function pager(key, pg) {
    const p = Number(pg?.page || 1), t = Number(pg?.total_pages || 1);
    return `<div class="adm-foot adm-line"><span class="adm-flex">${Number(pg?.total || 0) ? `${Number(pg.total)} total · ` : ''}page ${p} of ${t}</span>
      <button type="button" class="adm-btn ghost sm" ${p <= 1 ? 'disabled' : ''} onclick="${S}.${key}.page=Math.max(1,${p}-1);loadAdminNotifications()">Previous</button>
      <button type="button" class="adm-btn ghost sm" ${p >= t ? 'disabled' : ''} onclick="${S}.${key}.page=${p}+1;loadAdminNotifications()">Next</button></div>`;
  }
  function segBtns(items, cur, setter) {
    return `<div class="adm-seg" role="group">${items.map(([v, l]) => `<button type="button" class="adm-seg-b${String(cur) === v ? ' is-on' : ''}" aria-pressed="${String(cur) === v}" onclick="${setter(v)}">${esc(l)}</button>`).join('')}</div>`;
  }
  function apStat(l, v, s, c, vc) {
    return `<div class="adm-kpi" style="border-top-color:${c}"><span>${esc(l)}</span><b class="adm-mono"${vc ? ` style="color:${vc}"` : ''}>${esc(v)}</b><small>${esc(s)}</small></div>`;
  }

  function renderDashboardCards(summary = {}) {
    const failed = Number(summary.failed_today || 0);
    return `<div class="adm-k6">
      ${apStat('CAMPAIGNS', Number(summary.total_notifications || 0), 'all time', '#1B5E3F')}
      ${apStat('SENT TODAY', Number(summary.sent_today || 0), 'delivered', '#1B5E3F', '#1B5E3F')}
      ${apStat('FAILED TODAY', failed, failed ? 'need attention' : 'all clear', '#B42318', failed ? '#B42318' : '')}
      ${apStat('SUCCESS', `${Number(summary.delivery_success_percent || 0)}%`, 'across all logs', '#2F55B5')}
      ${apStat('SCHEDULED', Number(summary.active_scheduled_jobs || 0), 'future or recurring', '#C27C0E')}
      ${apStat('PENDING', Number(summary.pending_deliveries || 0), 'queued or retrying', '#6B3FB0')}
    </div>`;
  }

  function renderTabs() {
    const tabs = [['campaigns', 'Campaigns'], ['templates', 'Templates'], ['logs', 'Delivery logs'], ['devices', 'Device tokens']];
    return `<div class="adm-bar adm-bar-plain">${segBtns(tabs, state.tab, (k) => `${S}.tab='${k}';loadAdminNotifications()`)}<span class="adm-flex"></span>
      <button type="button" class="adm-btn ghost" onclick="adminPushRunQueueNow()">Process queue</button>
      <button type="button" class="adm-btn" onclick="adminPushOpenCampaignModal()">+ Notification</button></div>`;
  }

  function renderCampaignsTab() {
    const campaigns = state.campaigns || [];
    const cards = campaigns.map((item) => {
      const sent = Number(item.sent_count || 0), total = Number(item.total_recipients || 0);
      const st = String(item.status || '').toLowerCase();
      const pct = total ? Math.min(100, Math.round(sent / total * 100)) : 0;
      return `<article class="adm-camp">
        <div class="adm-line"><b class="adm-s13 adm-flex adm-ell">${esc(item.title || 'Untitled notification')}</b>${chip(item.status)}</div>
        <p class="adm-s12 adm-camp-body">${esc(item.body || 'No message added yet.')}</p>
        <div class="adm-camp-del"><span class="adm-track"><i style="width:${pct}%"></i></span><span class="adm-mono adm-s11"><b>${sent}</b> / ${total} delivered</span></div>
        <div class="adm-tags">
          <span class="adm-pill">Target <b>${esc(titleCase(item.target_mode || 'all'))}</b></span>
          <span class="adm-pill">Send <b>${esc(titleCase(item.send_mode || 'immediate'))}</b></span>
          <span class="adm-pill">${item.scheduled_for ? 'Scheduled' : 'Created'} <b>${esc(fmtAdminDate(item.scheduled_for || item.created_at))}</b></span>
          <span class="adm-pill">Updated <b>${esc(fmtAdminDate(item.updated_at || item.created_at))}</b></span>
        </div>
        <div class="adm-line adm-end">
          <button type="button" class="adm-btn ghost sm is-green" onclick="adminPushSendTest(${Number(item.id)})">Send test to me</button>
          <span class="adm-flex"></span>
          <button type="button" class="adm-btn ghost sm" onclick="adminPushOpenCampaignModal(${Number(item.id)})">View</button>
          <button type="button" class="adm-btn ghost sm" onclick="adminPushDuplicateCampaign(${Number(item.id)})">Clone</button>
          ${st === 'scheduled' || st === 'processing' ? `<button type="button" class="adm-btn ghost sm" onclick="adminPushCancelCampaign(${Number(item.id)})">Cancel</button>` : ''}
          <button type="button" class="adm-btn ghost sm is-red" onclick="adminPushDeleteCampaign(${Number(item.id)})">Delete</button>
          <button type="button" class="adm-btn sm" onclick="adminPushOpenCampaignModal(${Number(item.id)}, true)">Edit</button>
        </div>
      </article>`;
    }).join('');
    return `<section class="adm-card">
      <div class="adm-bar">
        <input class="adm-in adm-grow" type="search" aria-label="Search campaigns" placeholder="Search title or message" value="${esc(state.campaignFilters.search || '')}" oninput="${S}.campaignFilters.search=this.value" onkeydown="if(event.key==='Enter'){${S}.campaignPagination.page=1;loadAdminNotifications()}">
        <select class="adm-in" aria-label="Status" onchange="${S}.campaignFilters.status=this.value;${S}.campaignPagination.page=1;loadAdminNotifications()">
          ${campaignStatusOptions().map((s) => `<option value="${s}" ${String(state.campaignFilters.status || 'all') === s ? 'selected' : ''}>${esc(s === 'all' ? 'All statuses' : titleCase(s))}</option>`).join('')}
        </select>
        <button type="button" class="adm-btn ghost" onclick="${S}.campaignPagination.page=1;loadAdminNotifications()">Search</button>
      </div>
      <div class="adm-camps">${cards || `<div class="adm-empty">No campaigns yet. Create one to send updates, reminders or announcements.<br><button type="button" class="adm-btn" style="margin-top:10px" onclick="adminPushOpenCampaignModal()">+ Notification</button></div>`}</div>
      ${pager('campaignPagination', state.campaignPagination)}
    </section>`;
  }

  function renderTemplatesTab() {
    const cards = (state.templates || []).map((item) => `<div class="adm-camp">
      <div class="adm-line"><b class="adm-s13 adm-flex adm-ell">${esc(item.name)}</b>${chip(item.is_active ? 'completed' : 'cancelled').replace('Completed', 'Active')}</div>
      <span class="adm-s11 adm-mute">${esc(item.description || 'No description')}</span>
      <div class="adm-tpl"><b class="adm-s12">${esc(item.title)}</b><span class="adm-s11">${esc(item.body)}</span></div>
      <div class="adm-line adm-end"><button type="button" class="adm-btn ghost sm is-red" onclick="adminPushDeleteTemplate(${Number(item.id)})">Delete</button><button type="button" class="adm-btn ghost sm" onclick="adminPushOpenTemplateModal(${Number(item.id)})">Edit</button><button type="button" class="adm-btn sm" onclick="adminPushUseTemplate(${Number(item.id)})">Use</button></div>
    </div>`).join('');
    return `<section class="adm-card">
      <div class="adm-bar"><span class="adm-col adm-flex"><b class="adm-s13">Templates</b><small class="adm-s11 adm-mute">Reusable content to start campaigns faster</small></span><button type="button" class="adm-btn" onclick="adminPushOpenTemplateModal()">+ Template</button></div>
      ${cards ? `<div class="adm-camps adm-camps-grid">${cards}</div>` : '<div class="adm-empty">No templates yet. Save one to reuse a title and message.<br><button type="button" class="adm-btn ghost" style="margin-top:10px" onclick="adminPushOpenTemplateModal()">+ Template</button></div>'}
    </section>`;
  }

  function renderLogsTab() {
    const f = state.logFilters;
    const csv = `/api/v1/admin/push-notifications/logs/export.csv?search=${encodeURIComponent(f.search || '')}&status=${encodeURIComponent(f.status || 'all')}&from_date=${encodeURIComponent(f.from_date || '')}&to_date=${encodeURIComponent(f.to_date || '')}`;
    const rows = (state.logs || []).map((row) => `<div class="adm-row adm-lrow">
      <span class="adm-col adm-min"><b class="adm-s12 adm-ell">${esc(row.notification_title || '—')}</b><span class="adm-s10 adm-mute adm-ell">${esc(row.display_name || row.email || '—')}</span></span>
      <span>${chip(row.status)}</span>
      <span class="adm-hm adm-s11">${esc(row.provider || '—')} · try ${Number(row.attempt_no || 1)}</span>
      <span class="adm-hm adm-s11">${esc(fmtAdminDate(row.delivered_at || row.created_at))}</span>
      <span class="adm-hm adm-s11 adm-red adm-ell" title="${esc(row.error_message || '')}">${esc(row.error_message || '')}</span>
    </div>`).join('');
    return `<section class="adm-card">
      <div class="adm-bar">
        <input class="adm-in adm-grow" type="search" aria-label="Search logs" placeholder="Search notification or user" value="${esc(f.search || '')}" oninput="${S}.logFilters.search=this.value" onkeydown="if(event.key==='Enter'){${S}.logsPagination.page=1;loadAdminNotifications()}">
        ${segBtns([['all', 'All'], ['sent', 'Sent'], ['failed', 'Failed']], f.status || 'all', (v) => `${S}.logFilters.status='${v}';${S}.logsPagination.page=1;loadAdminNotifications()`)}
        <input class="adm-in" type="date" aria-label="From" value="${esc(f.from_date || '')}" onchange="${S}.logFilters.from_date=this.value;${S}.logsPagination.page=1;loadAdminNotifications()">
        <input class="adm-in" type="date" aria-label="To" value="${esc(f.to_date || '')}" onchange="${S}.logFilters.to_date=this.value;${S}.logsPagination.page=1;loadAdminNotifications()">
        <a class="adm-btn ghost" href="${csv}">Export CSV</a>
      </div>
      <div class="adm-row adm-lrow adm-th"><span>NOTIFICATION · USER</span><span>STATUS</span><span class="adm-hm">PROVIDER</span><span class="adm-hm">TIME</span><span class="adm-hm">ERROR</span></div>
      ${rows || '<div class="adm-empty">No delivery logs found.</div>'}
      ${pager('logsPagination', state.logsPagination)}
    </section>`;
  }

  function renderDevicesTab() {
    const rows = (state.devices || []).map((row) => {
      const debug = getDeviceSessionDebug(row);
      const name = row.display_name || row.email || 'User';
      return `<div class="adm-row adm-drow">
        <span class="adm-col adm-min"><b class="adm-s12 adm-ell">${esc(name)}</b><span class="adm-s10 adm-mute adm-ell">${esc(row.email || '')}</span></span>
        <span class="adm-col adm-min"><span class="adm-s12 adm-ell">${esc(row.device_name || '—')}</span><span class="adm-s10 adm-mute">${esc(titleCase(row.platform || '—'))}${row.app_version ? ` · v${esc(row.app_version)}` : ''}</span></span>
        <span class="adm-hm adm-col adm-min"><span class="adm-mono adm-s10 adm-ell">${esc(row.token_preview || '')}</span><span class="adm-s10 adm-ell" style="color:${debug.tone === 'green' ? '#1B5E3F' : '#8A988F'}" title="${esc(debug.label)}">${esc(debug.label)}</span></span>
        <span class="adm-hm adm-s11">${esc(fmtAdminDate(row.last_seen_at))}</span>
      </div>`;
    }).join('');
    return `<section class="adm-card">
      <div class="adm-bar">
        <input class="adm-in adm-grow" type="search" aria-label="Search devices" placeholder="Search user, platform, device" value="${esc(state.deviceSearch || '')}" oninput="${S}.deviceSearch=this.value" onkeydown="if(event.key==='Enter'){${S}.devicesPagination.page=1;loadAdminNotifications()}">
        <button type="button" class="adm-btn ghost" onclick="${S}.devicesPagination.page=1;loadAdminNotifications()">Search</button>
      </div>
      <div class="adm-row adm-drow adm-th"><span>USER</span><span>DEVICE</span><span class="adm-hm">TOKEN · SESSION</span><span class="adm-hm">LAST SEEN</span></div>
      ${rows || '<div class="adm-empty">No device tokens found.</div>'}
      ${pager('devicesPagination', state.devicesPagination)}
    </section>`;
  }

  function renderAdminNotifications() {
    const root = document.getElementById('adminContent');
    if (!root) return;
    let body = '';
    if (state.tab === 'campaigns') body = renderCampaignsTab();
    else if (state.tab === 'templates') body = renderTemplatesTab();
    else if (state.tab === 'logs') body = renderLogsTab();
    else body = renderDevicesTab();
    root.innerHTML = `${renderDashboardCards(state.dashboard || {})}${renderTabs()}${body}`;
  }

  async function loadAdminNotifications() {
    const tab = state.tab || 'campaigns';
    const [dashboardData, plansData, tabData] = await Promise.all([
      fetchJson('/api/v1/admin/push-notifications/dashboard'),
      fetchJson('/api/admin/plans'),
      (async () => {
        if (tab === 'campaigns') {
          const f = state.campaignFilters;
          return fetchJson(`/api/v1/admin/push-notifications/campaigns?page=${state.campaignPagination.page}&page_size=${state.campaignPagination.page_size}&status=${encodeURIComponent(f.status || 'all')}&search=${encodeURIComponent(f.search || '')}`);
        }
        if (tab === 'logs') {
          const f = state.logFilters;
          const query = new URLSearchParams({
            page: String(state.logsPagination.page || 1),
            page_size: String(state.logsPagination.page_size || 20),
            status: f.status || 'all',
            search: f.search || '',
          });
          if (f.from_date) query.set('from_date', f.from_date);
          if (f.to_date) query.set('to_date', f.to_date);
          return fetchJson(`/api/v1/admin/push-notifications/logs?${query.toString()}`);
        }
        if (tab === 'devices') {
          return fetchJson(`/api/v1/admin/push-notifications/devices?page=${state.devicesPagination.page}&page_size=${state.devicesPagination.page_size}&search=${encodeURIComponent(state.deviceSearch || '')}`);
        }
        return fetchJson('/api/v1/admin/push-notifications/templates');
      })(),
    ]);

    state.dashboard = dashboardData?.summary || null;
    state.plans = plansData?.plans || [];
    if (tab === 'campaigns') {
      state.campaigns = tabData?.campaigns || [];
      state.campaignPagination = tabData?.pagination || state.campaignPagination;
    } else if (tab === 'logs') {
      state.logs = tabData?.logs || [];
      state.logsPagination = tabData?.pagination || state.logsPagination;
    } else if (tab === 'devices') {
      state.devices = tabData?.devices || [];
      state.devicesPagination = tabData?.pagination || state.devicesPagination;
    } else {
      state.templates = tabData?.templates || [];
    }
    renderAdminNotifications();
  }

  async function loadTargetUsers(page) {
    const query = new URLSearchParams({
      page: String(page || 1),
      page_size: String(state.userPagination.page_size || 10),
      search: state.userSearch || '',
      active_only: 'true',
    });
    const result = await fetchJson(`/api/v1/admin/push-notifications/users?${query.toString()}`);
    state.users = result?.users || [];
    state.userPagination = result?.pagination || state.userPagination;
  }

  function renderUserPicker() {
    const list = document.getElementById('adminPushUserPicker');
    if (!list) return;
    list.innerHTML = (state.users || []).map((user) => `
      <label class="admin-push-user-row ${state.selectedUsers.has(user.id) ? 'selected' : ''}">
        <input type="checkbox" ${state.selectedUsers.has(user.id) ? 'checked' : ''} onchange="adminPushToggleUser(${user.id})">
        <div class="admin-push-user-copy">
          <div class="admin-push-user-name">${esc(user.display_name || user.email || `User ${user.id}`)}</div>
          <div class="admin-push-user-email">${esc(user.email || '')}</div>
          <div class="admin-push-user-meta">${esc(user.role || 'user')} • ${Number(user.push_device_count || 0)} devices</div>
        </div>
      </label>`).join('') || '<div style="color:var(--t3);padding:12px">No users found.</div>';
    const meta = document.getElementById('adminPushUserPickerMeta');
    if (meta) meta.textContent = `Page ${state.userPagination.page} of ${state.userPagination.total_pages || 1} • ${state.selectedUsers.size} selected`;
  }

  function renderUserPicker() {
    const list = document.getElementById('adminPushUserPicker');
    if (!list) return;
    const selectedCount = state.selectedUsers.size;
    list.innerHTML = (state.users || []).map((user) => `
      <label class="admin-push-user-row ${state.selectedUsers.has(user.id) ? 'selected' : ''}">
        <div class="admin-push-user-check">
          <input type="checkbox" ${state.selectedUsers.has(user.id) ? 'checked' : ''} onchange="adminPushToggleUser(${user.id})">
        </div>
        <div class="admin-push-user-copy">
          <div class="admin-push-user-topline">
            <div class="admin-push-user-name">${esc(user.display_name || user.email || `User ${user.id}`)}</div>
            <span class="admin-push-user-badge">${Number(user.push_device_count || 0)} device${Number(user.push_device_count || 0) === 1 ? '' : 's'}</span>
          </div>
          <div class="admin-push-user-email">${esc(user.email || '')}</div>
          <div class="admin-push-user-meta-row">
            <span class="admin-push-user-meta-chip">${esc(user.role || 'user')}</span>
            <span class="admin-push-user-meta-chip">${user.is_active === false ? 'inactive' : 'active'}</span>
            ${user.plan_name ? `<span class="admin-push-user-meta-chip">${esc(user.plan_name)}</span>` : ''}
          </div>
          ${(() => {
            const debug = getUserPushDebug(user);
            return `<div class="admin-push-user-debug tone-${esc(debug.tone)}">${esc(debug.label)}</div>`;
          })()}
        </div>
      </label>`).join('') || '<div style="color:var(--t3);padding:12px">No users found.</div>';
    const meta = document.getElementById('adminPushUserPickerMeta');
    if (meta) meta.innerHTML = `
      <span class="admin-push-meta-pill tone-blue"><span class="admin-push-meta-pill-label">Page</span><strong>${state.userPagination.page} / ${state.userPagination.total_pages || 1}</strong></span>
      <span class="admin-push-meta-pill tone-green"><span class="admin-push-meta-pill-label">Selected</span><strong>${selectedCount}</strong></span>`;
  }

  function collectCampaignForm(editingId) {
    const sendMode = document.getElementById('adminPushSendMode')?.value || 'immediate';
    const isActive = document.getElementById('adminPushIsActive')?.checked !== false;
    let status = document.getElementById('adminPushStatus')?.value || (sendMode === 'immediate' ? 'queued' : 'scheduled');
    if (!isActive && status !== 'cancelled') status = 'draft';
    else if (isActive && status === 'draft') status = sendMode === 'immediate' ? 'queued' : 'scheduled';
    return {
      id: editingId || null,
      title: document.getElementById('adminPushTitle')?.value?.trim() || '',
      body: document.getElementById('adminPushBody')?.value?.trim() || '',
      image_url: document.getElementById('adminPushImageUrl')?.value?.trim() || '',
      redirect_url: document.getElementById('adminPushRedirectUrl')?.value?.trim() || '',
      notification_type: document.getElementById('adminPushType')?.value || 'general',
      priority: document.getElementById('adminPushPriority')?.value || 'normal',
      status,
      is_active: isActive,
      target_config: {
        target_mode: document.getElementById('adminPushTargetMode')?.value || 'all',
        user_ids: [...state.selectedUsers],
        roles: [...document.querySelectorAll('.admin-push-role-cb:checked')].map((node) => node.value).filter(Boolean),
        plan_ids: [...document.querySelectorAll('.admin-push-plan-cb:checked')].map((node) => Number(node.value)).filter((value) => value > 0),
        topics: (document.getElementById('adminPushTopics')?.value || '').split(',').map((item) => item.trim()).filter(Boolean),
        channels: (document.getElementById('adminPushChannels')?.value || '').split(',').map((item) => item.trim()).filter(Boolean),
        active_only: document.getElementById('adminPushActiveOnly')?.checked === true,
        has_push_device: document.getElementById('adminPushHasDevice')?.checked === true,
      },
      schedule: {
        send_mode: document.getElementById('adminPushSendMode')?.value || 'immediate',
        recurrence_type: document.getElementById('adminPushRecurrenceType')?.value || 'none',
        recurrence_interval: Number(document.getElementById('adminPushRecurrenceInterval')?.value || 1),
        schedule_date: document.getElementById('adminPushScheduleDate')?.value || '',
        schedule_time: document.getElementById('adminPushScheduleTime')?.value || '',
        timezone: document.getElementById('adminPushTimezone')?.value || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Calcutta',
        start_date: document.getElementById('adminPushStartDate')?.value || '',
        end_date: document.getElementById('adminPushEndDate')?.value || '',
        expiry_at: (() => {
          const date = document.getElementById('adminPushExpiryDate')?.value || '';
          const time = document.getElementById('adminPushExpiryTime')?.value || '';
          return date ? `${date}T${time || '23:59'}:00` : '';
        })(),
      },
    };
  }

  function campaignPreview(campaign) {
    return `
      <div class="admin-push-preview-card">
        <div class="admin-push-preview-type">${esc(campaign?.notification_type || 'general')}</div>
        <div class="admin-push-preview-title">${esc(campaign?.title || 'Notification title')}</div>
        <div class="admin-push-preview-body">${esc(campaign?.body || 'Notification body preview')}</div>
        ${(campaign?.redirect_url || campaign?.image_url) ? `<div class="admin-push-preview-link">${esc(campaign?.redirect_url || campaign?.image_url || '')}</div>` : ''}
      </div>`;
  }

  async function adminPushOpenCampaignModal(id, editMode) {
    try {
      const campaign = id ? await fetchJson(`/api/v1/admin/push-notifications/campaigns/${id}`).then((r) => r?.campaign || null) : null;
      state.selectedUsers = new Set(((campaign?.target_config?.user_ids) || []).map((value) => Number(value)).filter((value) => value > 0));
      await loadTargetUsers(1);
      const targetConfig = campaign?.target_config || {};
      const schedule = campaign || {};
      const statusOptions = [...new Set(['draft', 'queued', 'scheduled', 'processing', 'completed', 'failed', 'cancelled', String(campaign?.status || '').toLowerCase()].filter(Boolean))];
      window.__modalClassName = 'modal-wide admin-push-modal-shell';
      openModal(id ? (editMode ? 'Edit Notification' : 'Notification Details') : 'Create Notification', `
        <div class="admin-push-modal-toolbar">
          <div class="admin-push-modal-toolbar-copy">
            <div class="admin-push-kicker">Notification Studio</div>
            <div class="admin-push-modal-toolbar-title">${esc(id ? (editMode ? 'Edit campaign' : 'Campaign details') : 'New campaign')}</div>
          </div>
          <div class="admin-push-modal-toolbar-actions">
            ${(!editMode && id) ? '' : `<button class="btn btn-s" onclick="adminPushSendTest(${id || 'null'})">Send test</button>`}
            ${id ? `<button class="btn btn-s" onclick="adminPushDuplicateCampaign(${id})">Clone</button>` : ''}
            <button class="btn btn-g" onclick="closeModal()">Close</button>
          </div>
        </div>
        <div class="admin-push-builder">
          <div class="admin-push-builder-main">
            <section class="card admin-push-section-card">
              <div class="admin-push-section-head">
                <div>
                  <div class="admin-push-section-title">Content</div>
                  <div class="admin-push-section-sub">Define the message copy, links, and delivery settings.</div>
                </div>
              </div>
              <div class="admin-push-grid admin-push-grid-2">
                <label class="fl">Title<input class="fi" id="adminPushTitle" maxlength="80" value="${esc(campaign?.title || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Type<select class="fi" id="adminPushType" ${!editMode && id ? 'disabled' : ''}>${templateTypeOptions().map((item) => `<option value="${item}" ${String(campaign?.notification_type || 'general') === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
              </div>
              <label class="fl admin-push-stack-gap">Message<textarea class="fi" id="adminPushBody" rows="6" maxlength="250" ${!editMode && id ? 'disabled' : ''}>${esc(campaign?.body || '')}</textarea></label>
              <div class="admin-push-grid admin-push-grid-2 admin-push-stack-gap">
                <label class="fl">Image URL<input class="fi" id="adminPushImageUrl" value="${esc(campaign?.image_url || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Redirect URL<input class="fi" id="adminPushRedirectUrl" value="${esc(campaign?.redirect_url || '')}" ${!editMode && id ? 'disabled' : ''}></label>
              </div>
              <div class="admin-push-grid admin-push-grid-4 admin-push-stack-gap">
                <label class="fl">Priority<select class="fi" id="adminPushPriority" ${!editMode && id ? 'disabled' : ''}>${['low', 'normal', 'high', 'critical'].map((item) => `<option value="${item}" ${String(campaign?.priority || 'normal') === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
                <label class="fl">Status<select class="fi" id="adminPushStatus" ${!editMode && id ? 'disabled' : ''}>${statusOptions.map((item) => `<option value="${item}" ${String(campaign?.status || (campaign?.send_mode === 'immediate' ? 'queued' : 'scheduled')).toLowerCase() === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
                <label class="fl">Send Mode<select class="fi" id="adminPushSendMode" ${!editMode && id ? 'disabled' : ''}>${['immediate', 'scheduled', 'recurring'].map((item) => `<option value="${item}" ${String(campaign?.send_mode || 'immediate') === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
                <label class="fl admin-push-toggle-field"><span>Active</span><input id="adminPushIsActive" type="checkbox" ${campaign?.is_active !== false ? 'checked' : ''} ${!editMode && id ? 'disabled' : ''}></label>
              </div>
            </section>

            <section class="card admin-push-section-card">
              <div class="admin-push-section-head">
                <div>
                  <div class="admin-push-section-title">Scheduling</div>
                  <div class="admin-push-section-sub">Send immediately, schedule a future run, or set recurrence.</div>
                </div>
              </div>
              <div class="admin-push-grid admin-push-grid-3">
                <label class="fl">Schedule Date<input class="fi" id="adminPushScheduleDate" type="date" value="${esc(schedule?.schedule_date || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Schedule Time<input class="fi" id="adminPushScheduleTime" type="time" value="${esc(schedule?.schedule_time || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Time Zone<input class="fi" id="adminPushTimezone" value="${esc(schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Calcutta')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Recurring<select class="fi" id="adminPushRecurrenceType" ${!editMode && id ? 'disabled' : ''}>${['none', 'daily', 'weekly', 'monthly'].map((item) => `<option value="${item}" ${String(schedule?.recurrence_type || 'none') === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}</select></label>
                <label class="fl">Repeat every<input class="fi" id="adminPushRecurrenceInterval" type="number" min="1" value="${Number(schedule?.recurrence_interval || 1)}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Start Date<input class="fi" id="adminPushStartDate" type="date" value="${esc(schedule?.start_date || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">End Date<input class="fi" id="adminPushEndDate" type="date" value="${esc(schedule?.end_date || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Expiry Date<input class="fi" id="adminPushExpiryDate" type="date" value="${esc(String(schedule?.expiry_at || '').slice(0, 10) || '')}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Expiry Time<input class="fi" id="adminPushExpiryTime" type="time" value="${esc(String(schedule?.expiry_at || '').slice(11, 16) || '')}" ${!editMode && id ? 'disabled' : ''}></label>
              </div>
            </section>

            <section class="card admin-push-section-card">
              <div class="admin-push-section-head">
                <div>
                  <div class="admin-push-section-title">Targeting</div>
                  <div class="admin-push-section-sub">Choose recipients by users, roles, topics, channels, or filters.</div>
                </div>
              </div>
              <div class="admin-push-grid admin-push-grid-2">
                <label class="fl">Mode<select class="fi" id="adminPushTargetMode" ${!editMode && id ? 'disabled' : ''}>${[['all', 'All users'], ['selected_users', 'Selected users'], ['roles', 'User roles'], ['topic', 'Topics / channels'], ['active_only', 'Active users only'], ['custom_filters', 'Custom filters']].map(([key, label]) => `<option value="${key}" ${String(targetConfig?.target_mode || 'all') === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
                <label class="fl">Topics<input class="fi" id="adminPushTopics" placeholder="billing, offers" value="${esc((targetConfig?.topics || []).join(', '))}" ${!editMode && id ? 'disabled' : ''}></label>
                <label class="fl">Channels<input class="fi" id="adminPushChannels" placeholder="android, ios" value="${esc((targetConfig?.channels || []).join(', '))}" ${!editMode && id ? 'disabled' : ''}></label>
                <div class="admin-push-target-switches">
                  <label class="fl admin-push-toggle-field"><span>Active only</span><input id="adminPushActiveOnly" type="checkbox" ${targetConfig?.active_only ? 'checked' : ''} ${!editMode && id ? 'disabled' : ''}></label>
                  <label class="fl admin-push-toggle-field"><span>Push device only</span><input id="adminPushHasDevice" type="checkbox" ${targetConfig?.has_push_device ? 'checked' : ''} ${!editMode && id ? 'disabled' : ''}></label>
                </div>
              </div>
              <div class="admin-push-grid admin-push-grid-2 admin-push-stack-gap">
                <div class="admin-push-selection-box">
                  <div class="admin-push-mini-title">Roles</div>
                  <div class="admin-push-selection-list">${['admin', 'user'].map((role) => `<label class="admin-push-checkbox-chip"><input class="admin-push-role-cb" type="checkbox" value="${role}" ${(targetConfig?.roles || []).includes(role) ? 'checked' : ''} ${!editMode && id ? 'disabled' : ''}><span>${esc(role)}</span></label>`).join('')}</div>
                </div>
                <div class="admin-push-selection-box">
                  <div class="admin-push-mini-title">Plans</div>
                  <div class="admin-push-selection-list">${(state.plans || []).map((plan) => `<label class="admin-push-checkbox-chip"><input class="admin-push-plan-cb" type="checkbox" value="${plan.id}" ${((targetConfig?.plan_ids) || []).includes(Number(plan.id)) ? 'checked' : ''} ${!editMode && id ? 'disabled' : ''}><span>${esc(plan.name)}</span></label>`).join('') || '<span style="color:var(--t3)">No plans</span>'}</div>
                </div>
              </div>
              <div class="admin-push-selection-box admin-push-stack-gap">
                <div class="admin-push-user-picker-head">
                  <div>
                    <div class="admin-push-mini-title">Selected users</div>
                    <div id="adminPushUserPickerMeta" class="admin-push-meta"></div>
                  </div>
                  ${!editMode && id ? '' : `<div class="admin-push-user-toolbar"><div class="admin-push-user-search-wrap"><span class="admin-push-user-search-icon">&#9906;</span><input class="fi" id="adminPushUserSearch" placeholder="Search users by name or email" value="${esc(state.userSearch || '')}" oninput="window.__adminPushState.userSearch=this.value"></div><button class="btn btn-s btn-sm" onclick="adminPushRefreshUserPicker(1)">Search</button><button class="btn btn-s btn-sm" onclick="adminPushSelectVisibleUsers()">Select visible</button></div>`}
                </div>
                <div id="adminPushUserPicker" class="admin-push-user-picker"></div>
                <div class="admin-push-user-pager">
                  <button class="admin-push-page-btn" onclick="adminPushRefreshUserPicker(Math.max(1, (window.__adminPushState.userPagination.page || 1)-1))" ${state.userPagination.page <= 1 ? 'disabled' : ''}><span class="admin-push-page-arrow">&#8592;</span><span>Previous</span></button>
                  <div class="admin-push-page-pill">${state.userPagination.page} / ${state.userPagination.total_pages || 1}</div>
                  <button class="admin-push-page-btn" onclick="adminPushRefreshUserPicker((window.__adminPushState.userPagination.page || 1)+1)" ${state.userPagination.page >= (state.userPagination.total_pages || 1) ? 'disabled' : ''}><span>Next</span><span class="admin-push-page-arrow">&#8594;</span></button>
                </div>
              </div>
            </section>
          </div>

          <aside class="admin-push-builder-side">
            <div class="card admin-push-side-card">
              <div class="admin-push-section-title">Preview</div>
              ${campaignPreview(campaign)}
              ${id && !editMode ? `<div class="admin-push-meta" style="margin-top:12px">Created ${fmtAdminDate(campaign?.created_at)} by ${esc(campaign?.created_by_name || '-')}</div>` : ''}
            </div>
            <div class="card admin-push-side-card">
              <div class="admin-push-section-title">Quick actions</div>
              <div class="admin-push-quick-actions">
                ${(!editMode && id) ? '' : `<button class="btn btn-s" onclick="adminPushSendTest(${id || 'null'})">Send test to me</button>`}
                ${id ? `<button class="btn btn-s" onclick="adminPushDuplicateCampaign(${id})">Clone campaign</button>` : ''}
                ${id ? `<button class="btn btn-s" onclick="adminPushRunQueueNow()">Process queue now</button>` : ''}
              </div>
            </div>
          </aside>
        </div>
        <div class="fa admin-push-modal-actions">
          <button class="btn btn-g" onclick="closeModal()">Close</button>
          ${(!editMode && id) ? '' : `<button id="adminPushSaveCampaignBtn" class="btn btn-p" onclick="adminPushSaveCampaign(${id || 'null'})" ${state.savingCampaign ? 'disabled' : ''}>${state.savingCampaign ? 'Saving...' : (id ? 'Save Changes' : 'Save Notification')}</button>`}
        </div>`);
      renderUserPicker();
    } catch (err) {
      toast(err?.message || 'Could not load notification', 'error');
    }
  }

  async function adminPushSaveCampaign(id) {
    if (state.savingCampaign) return;
    state.savingCampaign = true;
    const saveButton = document.getElementById('adminPushSaveCampaignBtn');
    if (saveButton) {
      saveButton.disabled = true;
      saveButton.textContent = 'Saving...';
    }
    try {
      const result = await fetchWithBody(id ? `/api/v1/admin/push-notifications/campaigns/${id}` : '/api/v1/admin/push-notifications/campaigns', id ? 'PUT' : 'POST', collectCampaignForm(id));
      closeModal();
      toast(id ? 'Notification updated' : 'Notification saved', 'success');
      if (result?.campaign?.status && String(result.campaign.status).toLowerCase() !== 'draft') {
        setTimeout(() => loadAdminNotifications().catch(() => {}), 300);
      }
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not save notification', 'error');
      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = id ? 'Save Changes' : 'Save Notification';
      }
    } finally {
      state.savingCampaign = false;
    }
  }

  async function adminPushDeleteCampaign(id) {
    if (!await confirmDialog('Delete this notification campaign?')) return;
    try {
      await fetchWithBody(`/api/v1/admin/push-notifications/campaigns/${id}`, 'DELETE');
      toast('Notification deleted', 'success');
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not delete notification', 'error');
    }
  }

  async function adminPushDuplicateCampaign(id) {
    try {
      await fetchWithBody(`/api/v1/admin/push-notifications/campaigns/${id}/duplicate`, 'POST', {});
      toast('Notification cloned', 'success');
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not clone notification', 'error');
    }
  }

  async function adminPushCancelCampaign(id) {
    if (!await confirmDialog('Cancel this scheduled notification?')) return;
    try {
      await fetchWithBody(`/api/v1/admin/push-notifications/campaigns/${id}/cancel`, 'POST', {});
      toast('Scheduled notification cancelled', 'success');
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not cancel notification', 'error');
    }
  }

  async function adminPushRunQueueNow() {
    try {
      const result = await fetchWithBody('/api/v1/admin/push-notifications/process-now', 'POST', {});
      toast(`Queue processed (${Number(result?.outcome?.processed || 0)} schedule${Number(result?.outcome?.processed || 0) === 1 ? '' : 's'})`, 'success');
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not process queue', 'error');
    }
  }

  async function adminPushSendTest(campaignId) {
    try {
      let payload;
      if (campaignId) {
        const campaign = await fetchJson(`/api/v1/admin/push-notifications/campaigns/${campaignId}`).then((r) => r?.campaign || null);
        payload = {
          user_id: typeof _currentUserId !== 'undefined' ? _currentUserId : null,
          title: campaign?.title || 'Test notification',
          body: campaign?.body || 'Test notification body',
          image_url: campaign?.image_url || '',
          redirect_url: campaign?.redirect_url || '',
          notification_type: campaign?.notification_type || 'general',
          priority: campaign?.priority || 'normal',
        };
      } else {
        payload = collectCampaignForm(null);
        payload.user_id = typeof _currentUserId !== 'undefined' ? _currentUserId : null;
      }
      const result = await fetchWithBody('/api/v1/admin/push-notifications/test', 'POST', payload);
      toast(`Test notification sent to ${Number(result?.result?.sent_count || 0)} device${Number(result?.result?.sent_count || 0) === 1 ? '' : 's'}`, 'success');
    } catch (err) {
      toast(err?.message || 'Could not send test notification', 'error');
    }
  }

  async function adminPushOpenTemplateModal(id) {
    const template = id ? (state.templates || []).find((item) => Number(item.id) === Number(id)) : null;
    openModal(id ? 'Edit Template' : 'New Template', `
      <div style="display:grid;gap:12px">
        <label class="fl">Template Name<input class="fi" id="adminPushTemplateName" value="${esc(template?.name || '')}"></label>
        <label class="fl">Description<input class="fi" id="adminPushTemplateDescription" value="${esc(template?.description || '')}"></label>
        <label class="fl">Title<input class="fi" id="adminPushTemplateTitle" maxlength="80" value="${esc(template?.title || '')}"></label>
        <label class="fl">Message<textarea class="fi" id="adminPushTemplateBody" rows="5" maxlength="250">${esc(template?.body || '')}</textarea></label>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">
          <label class="fl">Image URL<input class="fi" id="adminPushTemplateImage" value="${esc(template?.image_url || '')}"></label>
          <label class="fl">Redirect URL<input class="fi" id="adminPushTemplateRedirect" value="${esc(template?.redirect_url || '')}"></label>
        </div>
      </div>
      <div class="fa" style="margin-top:16px;justify-content:flex-end">
        <button class="btn btn-g" onclick="closeModal()">Cancel</button>
        <button class="btn btn-p" onclick="adminPushSaveTemplate(${id || 'null'})">${id ? 'Save Template' : 'Create Template'}</button>
      </div>`);
  }

  async function adminPushSaveTemplate(id) {
    try {
      const payload = {
        name: document.getElementById('adminPushTemplateName')?.value?.trim() || '',
        description: document.getElementById('adminPushTemplateDescription')?.value?.trim() || '',
        title: document.getElementById('adminPushTemplateTitle')?.value?.trim() || '',
        body: document.getElementById('adminPushTemplateBody')?.value?.trim() || '',
        image_url: document.getElementById('adminPushTemplateImage')?.value?.trim() || '',
        redirect_url: document.getElementById('adminPushTemplateRedirect')?.value?.trim() || '',
      };
      await fetchWithBody(id ? `/api/v1/admin/push-notifications/templates/${id}` : '/api/v1/admin/push-notifications/templates', id ? 'PUT' : 'POST', payload);
      closeModal();
      toast(id ? 'Template updated' : 'Template created', 'success');
      state.tab = 'templates';
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not save template', 'error');
    }
  }

  async function adminPushDeleteTemplate(id) {
    if (!await confirmDialog('Delete this notification template?')) return;
    try {
      await fetchWithBody(`/api/v1/admin/push-notifications/templates/${id}`, 'DELETE');
      toast('Template deleted', 'success');
      await loadAdminNotifications();
    } catch (err) {
      toast(err?.message || 'Could not delete template', 'error');
    }
  }

  function adminPushUseTemplate(id) {
    const template = (state.templates || []).find((item) => Number(item.id) === Number(id));
    if (!template) return;
    adminPushOpenCampaignModal().then(() => {
      const title = document.getElementById('adminPushTitle');
      const body = document.getElementById('adminPushBody');
      const image = document.getElementById('adminPushImageUrl');
      const redirect = document.getElementById('adminPushRedirectUrl');
      const type = document.getElementById('adminPushType');
      const priority = document.getElementById('adminPushPriority');
      if (title) title.value = template.title || '';
      if (body) body.value = template.body || '';
      if (image) image.value = template.image_url || '';
      if (redirect) redirect.value = template.redirect_url || '';
      if (type) type.value = template.notification_type || 'general';
      if (priority) priority.value = template.priority || 'normal';
    });
  }

  async function adminPushRefreshUserPicker(page) {
    try {
      await loadTargetUsers(page);
      renderUserPicker();
    } catch (err) {
      toast(err?.message || 'Could not load users', 'error');
    }
  }

  function adminPushToggleUser(userId) {
    if (state.selectedUsers.has(userId)) state.selectedUsers.delete(userId);
    else state.selectedUsers.add(userId);
    renderUserPicker();
  }

  function adminPushSelectVisibleUsers() {
    (state.users || []).forEach((user) => state.selectedUsers.add(Number(user.id)));
    renderUserPicker();
  }

  window.loadAdminNotifications = loadAdminNotifications;
  window.renderAdminNotifications = renderAdminNotifications;
  window.adminPushOpenCampaignModal = adminPushOpenCampaignModal;
  window.adminPushSaveCampaign = adminPushSaveCampaign;
  window.adminPushDeleteCampaign = adminPushDeleteCampaign;
  window.adminPushDuplicateCampaign = adminPushDuplicateCampaign;
  window.adminPushCancelCampaign = adminPushCancelCampaign;
  window.adminPushRunQueueNow = adminPushRunQueueNow;
  window.adminPushSendTest = adminPushSendTest;
  window.adminPushOpenTemplateModal = adminPushOpenTemplateModal;
  window.adminPushSaveTemplate = adminPushSaveTemplate;
  window.adminPushDeleteTemplate = adminPushDeleteTemplate;
  window.adminPushUseTemplate = adminPushUseTemplate;
  window.adminPushRefreshUserPicker = adminPushRefreshUserPicker;
  window.adminPushToggleUser = adminPushToggleUser;
  window.adminPushSelectVisibleUsers = adminPushSelectVisibleUsers;
})();
