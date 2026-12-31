// AI Lookup (tab "ailookup"): ask questions about your own data. Green header with the plan chip, Offline / Online
// switch, Recent and New chat; a suggestion grid when the chat is empty; answers rendered as text + compact rows
// (from "- label: amount" lines) with a source chip, Copy and follow-up questions; a sticky input with voice; and
// compact pop-ups for recent questions (search, ask again, remove, clear all) and the plan / modes.
// Loaded before app.js; app.js calls loadAiLookup() from switchTab.
(function (root) {
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const esc = s => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const AREAS = {
    expenses: { label: 'Expenses', code: 'EX', fg: '#1B5E3F', bg: '#E6F0EA' },
    friends: { label: 'Friends', code: 'FR', fg: '#8E5BA8', bg: '#F3ECF8' },
    emis: { label: 'EMIs', code: 'EM', fg: '#2F55B5', bg: '#E8EEFB' },
    cards: { label: 'Cards', code: 'CC', fg: '#6B3FB0', bg: '#F1EAFB' },
    recurring: { label: 'Recurring', code: 'RC', fg: '#C27C0E', bg: '#FDF1D8' },
    banks: { label: 'Banks', code: 'BK', fg: '#2F7A6B', bg: '#E2F2EE' },
    petrol: { label: 'Petrol', code: 'PT', fg: '#B4533A', bg: '#FBEAE3' },
    trips: { label: 'Trips', code: 'TP', fg: '#3B7EA1', bg: '#E4F1F7' },
    trackers: { label: 'Trackers', code: 'TR', fg: '#3B7EA1', bg: '#E4F1F7' },
    overview: { label: 'Overview', code: 'OV', fg: '#1B5E3F', bg: '#E6F0EA' },
    other: { label: 'Other', code: 'AI', fg: '#4A5A51', bg: '#EEF1EF' },
  };
  // Questions the offline engine answers (same list the server suggests).
  const SUGGESTIONS = [
    ['expenses', 'What is my total expense this year?'],
    ['friends', 'Who owes me money?'],
    ['emis', 'Which EMIs are active?'],
    ['cards', 'How much is my credit card due this month?'],
    ['recurring', 'What are my recurring monthly payments?'],
    ['banks', 'Show my bank account balances'],
    ['expenses', 'What did I spend today?'],
    ['expenses', 'Show my recent transactions'],
    ['expenses', 'What are my top expenses?'],
  ];
  const FOLLOW = {
    expenses: ['What are my top expenses?', 'Show my recent transactions', 'What is my total expense this year?'],
    friends: ['Who do I owe money to?', 'Which EMIs are active?'],
    emis: ['How much is my credit card due this month?', 'Show my bank account balances'],
    cards: ['Show my bank account balances', 'What are my recurring monthly payments?'],
    recurring: ['Show my bank account balances', 'Which EMIs are active?'],
    banks: ['How much is my credit card due this month?', 'What are my recurring monthly payments?'],
    petrol: ['What is my total expense this year?'],
    trips: ['Who owes me money?'],
    trackers: ['What did I spend today?'],
    overview: ['What are my top expenses?', 'Who owes me money?'],
    other: ['What is my total expense this year?', 'Who owes me money?', 'Which EMIs are active?'],
  };
  const MONEY_RE = /(?:[₹$€£¥]|\b[A-Z]{3}\s)\s?[-−]?\d[\d,]*(?:\.\d+)?/;

  // ── pure helpers (exported for tests) ────────────────────────────────────
  function areaOf(intent, question) {
    const i = String(intent || '').toLowerCase();
    if (/^(active_)?emi|emis$/.test(i)) return 'emis';
    if (i.startsWith('bank')) return 'banks';
    if (i.startsWith('credit_card')) return 'cards';
    if (/friend|owe/.test(i)) return 'friends';
    if (i.startsWith('petrol')) return 'petrol';
    if (i.startsWith('recurring')) return 'recurring';
    if (i.startsWith('trip')) return 'trips';
    if (i === 'financial_overview') return 'overview';
    if (/expense|category|^top_|extra|fair/.test(i)) return 'expenses';
    const q = String(question || '').toLowerCase();
    if (/\bemis?\b|loan/.test(q)) return 'emis';
    if (/credit|card/.test(q)) return 'cards';
    if (/bank|balance|account/.test(q)) return 'banks';
    if (/owe|friend|split/.test(q)) return 'friends';
    if (/recurring|subscription/.test(q)) return 'recurring';
    if (/petrol|fuel|diesel/.test(q)) return 'petrol';
    if (/\btrips?\b/.test(q)) return 'trips';
    if (/tracker|habit|milk/.test(q)) return 'trackers';
    if (/expense|spen[dt]|transaction|bought|purchase/.test(q)) return 'expenses';
    return 'other';
  }
  function areaMeta(key) { return AREAS[key] || AREAS.other; }

  // Inline formatting: **bold**, `code`, and money amounts in the mono face.
  function inline(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(new RegExp(MONEY_RE.source, 'g'), m => `<b class="ail-amt">${m}</b>`);
  }
  // Splits an answer into paragraphs and rows. "- Beer: ₹250 (extra)" becomes a row {label:'Beer', value:'₹250', note:'(extra)'};
  // a bullet without an amount stays a plain list row.
  function parseAnswer(text) {
    const blocks = [];
    let para = [];
    let rows = null;
    const flushPara = () => { if (para.length) blocks.push({ type: 'p', lines: para }); para = []; };
    const flushRows = () => { if (rows && rows.length) blocks.push({ type: 'rows', rows }); rows = null; };
    for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
      const line = raw.trim();
      if (!line) { flushPara(); flushRows(); continue; }
      const bullet = line.match(/^(?:[-•*]|\d+[.)])\s+(.+)$/);
      if (!bullet) { flushRows(); para.push(line); continue; }
      flushPara();
      rows = rows || [];
      const body = bullet[1].replace(/\*\*/g, '');
      const cut = body.indexOf(': ');
      const right = cut > 0 ? body.slice(cut + 2).trim() : '';
      const money = right.match(MONEY_RE);
      if (cut > 0 && money) {
        const value = money[0].trim();
        const note = right.replace(money[0], ' ').replace(/\s+/g, ' ').replace(/^[\s,;·-]+|[\s,;·]+$/g, '').replace(/,\s*,/g, ',').trim();
        rows.push({ label: body.slice(0, cut).trim(), value, note });
      } else if (cut > 0 && right.length <= 24) {
        rows.push({ label: body.slice(0, cut).trim(), value: right, note: '' });
      } else {
        rows.push({ label: body, value: '', note: '' });
      }
    }
    flushPara(); flushRows();
    return blocks;
  }
  function plainText(text) { return String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim(); }

  function isUnlimited(st) { return !!st && (st.isAdmin || st.dailyFreeLimit === -1 || st.remainingFreeQueries === -1); }
  function planInfo(st) {
    if (!st) return { chip: 'AI Lookup', tone: 'gold', used: 0, limit: '—', left: null };
    const used = Number(st.usedToday) || 0;
    if (!st.modes?.offline && !st.modes?.online && !st.isAdmin) return { chip: 'Not in your plan', tone: 'red', used, limit: '0', left: 0 };
    if (st.isAdmin) return { chip: '★ Admin · unlimited', tone: 'gold', used, limit: '∞', left: null };
    if (isUnlimited(st)) return { chip: `★ ${st.planName || 'Plan'} · unlimited`, tone: 'gold', used, limit: '∞', left: null };
    const left = Math.max(0, Number(st.remainingFreeQueries) || 0);
    const limit = Number(st.dailyFreeLimit) || 0;
    return { chip: `${left}/${limit} left today`, tone: left ? 'gold' : 'red', used, limit: String(limit), left };
  }
  // Why a mode can't be used (null when it can).
  function modeBlock(st, mode) {
    if (!st) return null;
    if (st.modes?.[mode]) return null;
    if (mode === 'online' && st.allowed_modes?.online) return 'Online mode isn’t set up on the server yet (no OpenAI key).';
    return mode === 'online' ? 'Online mode isn’t included in your plan.' : 'Offline mode isn’t included in your plan.';
  }
  function pickMode(preferred, st) {
    const want = preferred === 'online' ? 'online' : 'offline';
    const modes = st?.modes;
    if (!modes) return want;
    if (modes[want]) return want;
    if (modes.online) return 'online';
    if (modes.offline) return 'offline';
    return want;
  }
  function modeLine(st, mode) {
    if (mode === 'online') return `Online${st?.online_model ? ` · ${st.online_model}` : ''} · answers any question from your live data`;
    return 'Offline · instant answers for common questions, no AI call';
  }
  function followUps(area, question, n = 2) {
    const q = String(question || '').trim().toLowerCase();
    return (FOLLOW[area] || FOLLOW.other).filter(x => x.toLowerCase() !== q).slice(0, n);
  }
  function dayLabel(date) {
    const d = date ? new Date(date) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    return `${String(d.getDate()).padStart(2, '0')} ${MON3[d.getMonth()]}`;
  }
  function filterHistory(list, q) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return list || [];
    return (list || []).filter(h => `${h.question || ''} ${h.response_preview || ''}`.toLowerCase().includes(s));
  }

  // ── state ────────────────────────────────────────────────────────────────
  const S = { status: null, hist: [], chat: [], convo: [], mode: 'offline', busy: false, hq: '', seq: 0 };
  const V = { rec: null, chunks: [], stream: null, busy: false };
  const $ = id => document.getElementById(id);
  const say = (m, t) => { if (typeof toast === 'function') toast(m, t || 'success'); };
  const access = () => (typeof _aiLookupAccessModes !== 'undefined' ? _aiLookupAccessModes : null);
  const isAdminUser = () => (typeof _userRole !== 'undefined' && _userRole === 'admin');

  async function loadAiLookup() {
    cleanupVoice();
    V.busy = false;
    S.chat = []; S.convo = []; S.busy = false; S.hq = '';
    const [st, hist] = await Promise.all([api('/api/ai/lookup/status'), api('/api/ai/lookup/history')]);
    S.status = st?.success ? st : null;
    if (!S.status) {
      const a = access() || {};
      const admin = isAdminUser();
      S.status = { modes: { offline: admin || !!a.offline, online: admin || !!a.online }, allowed_modes: { offline: admin || !!a.offline, online: admin || !!a.online }, isAdmin: admin, canAsk: true, usedToday: 0 };
    }
    S.hist = Array.isArray(hist?.history) ? hist.history : [];
    let saved = 'offline';
    try { saved = localStorage.getItem('ai_lookup_mode') || 'offline'; } catch (_e) { /* private mode */ }
    S.mode = pickMode(saved, S.status);
    const main = $('main');
    if (!main) return;
    main.innerHTML = `<div class="tab-content ail-page">
      <div class="ail-wrap">
        <div id="ailHead"></div>
        <div id="ailChat" class="ail-chat" aria-live="polite"></div>
        <div class="ail-inbar">
          <div class="ail-listen" id="ailListen" hidden></div>
          <div class="ail-box">
            <textarea id="aiInput" rows="1" aria-label="Ask a question" placeholder="Ask anything about your finances…" maxlength="1000"></textarea>
            <button type="button" class="ail-mic" id="aiVoiceBtn" data-act="mic" aria-label="Voice input" title="Record voice question">${ICON.mic}</button>
            <button type="button" class="ail-send" id="aiSendBtn" data-act="send" aria-label="Ask">Ask ${ICON.arrow}</button>
          </div>
          <span class="ail-hint" id="ailHint"></span>
        </div>
      </div>
    </div>`;
    const page = main.querySelector('.ail-page');
    page.addEventListener('click', onClick);
    const inp = $('aiInput');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(inp.value); } });
    inp.addEventListener('input', () => { grow(inp); paintInput(); });
    paintHead(); paintChat(); paintInput();
  }

  const ICON = {
    spark: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
    spark14: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/></svg>',
    clock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
    mic: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    arrow: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
  };

  // ── header ───────────────────────────────────────────────────────────────
  function paintHead() {
    const el = $('ailHead');
    if (!el) return;
    const st = S.status;
    const P = planInfo(st);
    const modeBtn = (key, label, dot) => {
      const on = S.mode === key;
      const block = modeBlock(st, key);
      return `<button type="button" class="ail-mode${on ? ' is-on' : ''}${block ? ' is-locked' : ''}" data-act="mode" data-mode="${key}" aria-pressed="${on}"${block ? ` aria-disabled="true" title="${esc(block)}"` : ` title="${key === 'online' ? 'AI answers any question' : 'Instant answers for common questions, no AI call'}"`}>${on ? `<i style="background:${dot}"></i>` : ''}${label}</button>`;
    };
    const limitHit = st && st.canAsk === false;
    el.innerHTML = `<div class="ail-hero emt-hero">
        <span class="ail-hic">${ICON.spark}</span>
        <div class="ail-htitle"><b>AI Lookup</b><span>Ask about expenses, loans, EMIs, cards, trips and more</span></div>
        <button type="button" class="ail-plan is-${P.tone}" data-act="plan">${esc(P.chip)}</button>
        <div class="ail-modes" role="group" aria-label="Mode">${modeBtn('offline', 'Offline', '#C27C0E')}${modeBtn('online', 'Online', '#1DA851')}</div>
        <button type="button" class="ail-hbtn" data-act="hist">${ICON.clock}Recent <span>${S.hist.length}</span></button>
        ${S.chat.length ? '<button type="button" class="ail-hbtn is-white" data-act="new">+ New chat</button>' : ''}
      </div>
      <div class="ail-mline"><i style="background:${S.mode === 'online' ? '#1DA851' : '#C27C0E'}"></i>${esc(modeLine(st, S.mode))}</div>
      ${limitHit ? `<div class="ail-warn">${esc(st.message || 'You have used all your AI lookups for today.')}</div>` : ''}`;
  }

  // ── chat ─────────────────────────────────────────────────────────────────
  function answerHtml(text) {
    return parseAnswer(text).map(b => {
      if (b.type === 'p') return `<p>${b.lines.map(inline).join('<br>')}</p>`;
      return `<div class="ail-rows">${b.rows.map(r => `<div class="ail-r${r.value ? '' : ' is-li'}"><span><b>${inline(r.label)}</b>${r.note ? `<small>${inline(r.note)}</small>` : ''}</span>${r.value ? `<em>${esc(r.value)}</em>` : ''}</div>`).join('')}</div>`;
    }).join('');
  }
  function botHtml(m, i) {
    if (m.typing) return `<div class="ail-msg is-bot"><span class="ail-av">${ICON.spark14}</span><div class="ail-card"><span class="ail-dots"><i></i><i></i><i></i></span></div></div>`;
    if (m.error) return `<div class="ail-msg is-bot"><span class="ail-av is-red">!</span><div class="ail-card is-err"><p>${inline(m.text)}</p>
      <div class="ail-foot"><span class="ail-sp"></span><button type="button" class="ail-ghost" data-act="retry" data-i="${i}">Try again</button></div></div></div>`;
    const A = areaMeta(m.area);
    const follow = m.follow || [];
    return `<div class="ail-msg is-bot" data-i="${i}"><span class="ail-av">${ICON.spark14}</span><div class="ail-card">
      ${answerHtml(m.text)}
      <div class="ail-foot">
        <span class="ail-src" style="color:${A.fg};background:${A.bg}">From ${esc(m.src || A.label)}</span>
        <span class="ail-meta">${esc(m.meta || '')}</span>
        <span class="ail-sp"></span>
        <button type="button" class="ail-ghost" data-act="copy" data-i="${i}" title="Copy answer">Copy</button>
      </div>
      ${follow.length ? `<div class="ail-follow">${follow.map(f => `<button type="button" data-act="ask" data-q="${esc(f)}">${esc(f)}</button>`).join('')}</div>` : ''}
    </div></div>`;
  }
  function paintChat(scroll) {
    const el = $('ailChat');
    if (!el) return;
    if (!S.chat.length) {
      el.classList.add('is-empty');
      el.innerHTML = `<div class="ail-empty">
        <b>What would you like to know?</b>
        <span>Ask in plain English — totals, trends, who owes what, upcoming EMIs, card dues. Answers come from your live data.</span>
      </div>
      <div class="ail-sugs">${SUGGESTIONS.map(([k, q]) => { const A = areaMeta(k); return `<button type="button" class="ail-sug" data-act="ask" data-q="${esc(q)}">
        <i style="color:${A.fg};background:${A.bg}">${A.code}</i><span><small>${A.label.toUpperCase()}</small>${esc(q)}</span><em>›</em></button>`; }).join('')}</div>`;
      return;
    }
    el.classList.remove('is-empty');
    el.innerHTML = S.chat.map((m, i) => (m.role === 'user' ? `<div class="ail-msg is-user"><div class="ail-ub">${esc(m.text).replace(/\n/g, '<br>')}</div></div>` : botHtml(m, i))).join('');
    if (scroll !== false) {
      const last = el.lastElementChild;
      if (last && last.scrollIntoView) last.scrollIntoView({ block: S.busy ? 'end' : 'start', behavior: 'smooth' });
    }
  }

  function paintInput() {
    const inp = $('aiInput');
    const send = $('aiSendBtn');
    const mic = $('aiVoiceBtn');
    const hint = $('ailHint');
    const listen = $('ailListen');
    if (!inp || !send) return;
    const recording = !!(V.rec && V.rec.state === 'recording');
    const blocked = S.status && S.status.canAsk === false;
    send.disabled = S.busy || !!blocked;
    send.classList.toggle('is-dim', !inp.value.trim());
    if (mic) {
      mic.classList.toggle('is-rec', recording);
      mic.classList.toggle('is-busy', V.busy && !recording);
      mic.disabled = V.busy && !recording;
      mic.innerHTML = recording ? ICON.stop : ICON.mic;
      mic.title = recording ? 'Stop recording' : 'Record voice question';
    }
    if (listen) {
      listen.hidden = !recording && !V.busy;
      listen.className = `ail-listen${recording ? ' is-rec' : ''}`;
      listen.innerHTML = recording ? '<i></i>Listening… speak your question, then tap the mic again.' : '<i></i>Turning your voice note into text…';
    }
    if (hint) hint.textContent = `Enter to send · Shift+Enter for a new line · ${S.mode === 'online' ? 'Answers use your live data' : 'Offline answers cover common questions'}`;
  }
  function grow(inp) { inp.style.height = 'auto'; inp.style.height = `${Math.min(inp.scrollHeight, 120)}px`; }

  // Same rewrite the old page used so "today's expenses" questions hit the offline rule.
  function rewriteQuestion(question) {
    const raw = String(question || '').trim();
    const n = raw.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (/\b(expense|expenses|spend|spent|spending|cost|costs)\b/.test(n) && /\btoday\b/.test(n)) return 'what did i spend today';
    return raw;
  }

  async function ask(text) {
    const q = String(text || '').trim();
    if (!q || S.busy) return;
    if (S.status && S.status.canAsk === false) { say(S.status.message || 'No AI lookups left today.', 'warning'); return; }
    const inp = $('aiInput');
    if (inp) { inp.value = ''; grow(inp); }
    if (typeof closeModal === 'function' && $('ailHistList')) closeModal();
    S.busy = true;
    S.chat.push({ role: 'user', text: q }, { role: 'bot', typing: true, q });
    paintHead(); paintChat(); paintInput();
    const r = await api('/api/ai/lookup', { method: 'POST', body: { question: rewriteQuestion(q), history: S.convo, mode: S.mode } });
    const slot = S.chat.length - 1;
    if (r?.ai_status) S.status = r.ai_status;
    if (r?.success && r.answer) {
      if (r.lookup_mode === 'online' || r.lookup_mode === 'offline') S.mode = r.lookup_mode;
      const meta = r.ai_meta || {};
      const area = areaOf(meta.resolved_intent || meta.detected_intent, q);
      S.chat[slot] = { role: 'bot', text: r.answer, q, area,
        meta: `${meta.provider === 'openai' ? (meta.model || 'Online') : meta.provider === 'training' ? 'Saved answer' : 'Offline'} · just now`,
        follow: followUps(area, q) };
      S.convo.push({ role: 'user', content: q }, { role: 'assistant', content: r.answer });
      const fresh = await api('/api/ai/lookup/history');
      if (Array.isArray(fresh?.history)) S.hist = fresh.history;
    } else {
      S.chat[slot] = { role: 'bot', error: true, q, text: r?.error || 'Something went wrong. Please try again.' };
    }
    S.busy = false;
    paintHead(); paintChat(); paintInput();
    if (inp) inp.focus();
  }

  function setMode(mode) {
    const block = modeBlock(S.status, mode);
    if (block) { say(block, 'warning'); return; }
    if (S.mode === mode) return;
    S.mode = mode;
    try { localStorage.setItem('ai_lookup_mode', mode); } catch (_e) { /* private mode */ }
    paintHead(); paintInput();
    say(`${mode === 'online' ? 'Online' : 'Offline'} mode`);
  }

  function copyAnswer(i) {
    const m = S.chat[i];
    if (!m) return;
    const txt = plainText(m.text);
    const done = () => say('Answer copied');
    try {
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(done, () => say('Could not copy', 'error'));
      else done();
    } catch (_e) { say('Could not copy', 'error'); }
  }

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'ask') ask(b.dataset.q);
    else if (act === 'send') ask($('aiInput')?.value);
    else if (act === 'mode') setMode(b.dataset.mode);
    else if (act === 'hist') openHistory();
    else if (act === 'plan') openPlan();
    else if (act === 'new') { S.chat = []; S.convo = []; paintHead(); paintChat(); paintInput(); $('aiInput')?.focus(); }
    else if (act === 'copy') copyAnswer(Number(b.dataset.i));
    else if (act === 'retry') { const m = S.chat[Number(b.dataset.i)]; if (m) { S.chat.splice(Number(b.dataset.i) - 1, 2); ask(m.q); } }
    else if (act === 'mic') toggleVoice();
  }

  // ── pop-ups ──────────────────────────────────────────────────────────────
  function openAilModal({ icon, red, gold, title, sub, body, foot, wide }) {
    root.__modalClassName = `pln-modal skd-modal trk-modal ail-modal${wide ? ' ail-wide' : ''}`;
    const head = `<span class="skd-mh"><span class="skd-mh-ic${red ? ' is-red' : ''}${gold ? ' ail-gold' : ''}">${icon}</span><span class="skd-mh-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></span>`;
    openModal(head, `${body}<div class="emt-pay-actions skd-foot ail-mfoot">${foot}</div>`);
  }

  function histRowsHtml() {
    const list = filterHistory(S.hist, S.hq);
    if (!list.length) return `<div class="ail-none">${S.hist.length ? 'Nothing found.' : 'No questions yet — ask one and it shows up here.'}</div>`;
    return list.map(h => {
      const A = areaMeta(areaOf(h.detected_intent, h.question));
      return `<div class="ail-h" data-id="${h.id}">
        <button type="button" class="ail-hmain" data-hact="load" data-id="${h.id}">
          <span class="ail-htop"><i style="color:${A.fg};background:${A.bg}">${A.label.toUpperCase()}</i><small>${esc(dayLabel(h.created_at))}</small></span>
          <b>${esc(h.question)}</b>
          <span class="ail-ha">${esc(plainText(h.response_preview || 'No answer saved'))}</span>
        </button>
        <span class="ail-hact"><button type="button" class="ail-ghost" data-hact="again" data-id="${h.id}">Ask again</button><button type="button" class="ail-ghost is-red" data-hact="del" data-id="${h.id}" aria-label="Remove from history">Remove</button></span>
      </div>`;
    }).join('');
  }
  function openHistory() {
    S.hq = '';
    openAilModal({ icon: ICON.clock, title: 'Recent questions', sub: `${S.hist.length} saved · newest first`, wide: true,
      body: `<input class="fi ail-hq" id="ailHq" type="search" placeholder="Search questions and answers" aria-label="Search history">
        <div class="ail-hlist" id="ailHistList">${histRowsHtml()}</div>`,
      foot: `<button type="button" class="ail-clear" data-hact="clear"${S.hist.length ? '' : ' disabled'}>Clear all history</button><span class="ail-mnote">Tap a question to open it in the chat</span>` });
    const box = document.getElementById('modalContent');
    $('ailHq')?.addEventListener('input', e => { S.hq = e.target.value; const l = $('ailHistList'); if (l) l.innerHTML = histRowsHtml(); });
    box?.addEventListener('click', onHistClick);
  }
  function loadFromHistory(h) {
    const area = areaOf(h.detected_intent, h.question);
    S.chat = [{ role: 'user', text: h.question }];
    S.convo = [{ role: 'user', content: h.question }];
    if (h.response_preview) {
      S.chat.push({ role: 'bot', text: h.response_preview, q: h.question, area, src: `history · ${dayLabel(h.created_at)}`, meta: 'Saved answer', follow: followUps(area, h.question) });
      S.convo.push({ role: 'assistant', content: h.response_preview });
    }
    closeModal();
    paintHead(); paintChat(); paintInput();
  }
  async function onHistClick(e) {
    const b = e.target.closest('[data-hact]');
    if (!b || b.disabled) return;
    const h = S.hist.find(x => String(x.id) === b.dataset.id);
    const act = b.dataset.hact;
    if (act === 'load' && h) loadFromHistory(h);
    else if (act === 'again' && h) { closeModal(); ask(h.question); }
    else if (act === 'del' && h) {
      b.disabled = true;
      const r = await api(`/api/ai/lookup/history/${h.id}`, { method: 'DELETE' });
      if (!r?.success) { b.disabled = false; say(r?.error || 'Could not remove it', 'error'); return; }
      S.hist = S.hist.filter(x => x.id !== h.id);
      const l = $('ailHistList'); if (l) l.innerHTML = histRowsHtml();
      const sub = document.querySelector('#modalContent .skd-mh-t small'); if (sub) sub.textContent = `${S.hist.length} saved · newest first`;
      paintHead();
      say('Removed from history');
    } else if (act === 'clear') openClear();
  }
  function openClear() {
    const n = S.hist.length;
    openAilModal({ icon: '!', red: true, title: 'Clear all history?', sub: 'Recent questions',
      body: `<div class="ail-ctext"><b>Remove all ${n} saved question${n === 1 ? '' : 's'}?</b><span>Your data isn’t affected — only the list of past questions.</span></div>`,
      foot: `<span class="skd-err" id="ailErr"></span><button class="btn btn-g" type="button" data-hact="back">Cancel</button><button class="btn btn-p pln-danger" type="button" id="ailClearGo">Clear history</button>` });
    document.querySelector('#modalContent [data-hact="back"]')?.addEventListener('click', openHistory);
    $('ailClearGo')?.addEventListener('click', async () => {
      const btn = $('ailClearGo');
      btn.disabled = true; btn.textContent = 'Clearing…';
      const r = await api('/api/ai/lookup/history', { method: 'DELETE' });
      if (!r?.success) { btn.disabled = false; btn.textContent = 'Clear history'; const err = $('ailErr'); if (err) err.textContent = r?.error || 'Could not clear history'; return; }
      S.hist = [];
      closeModal();
      paintHead();
      say('History cleared');
    });
  }
  function openPlan() {
    const st = S.status || {};
    const P = planInfo(st);
    const modeCard = (key, label, dot, text) => {
      const block = modeBlock(st, key);
      return `<div class="ail-pm${S.mode === key ? ' is-on' : ''}${block ? ' is-off' : ''}"><i style="background:${dot}"></i><span><b>${label}${S.mode === key ? ' · in use' : ''}</b><small>${text}</small>${block ? `<em>${esc(block)}</em>` : ''}</span></div>`;
    };
    openAilModal({ icon: '★', gold: true, title: st.isAdmin ? 'Admin · unlimited lookups' : (st.planName ? `${esc(st.planName)} plan` : 'Your AI Lookup plan'), sub: 'Your plan and AI modes',
      body: `<div class="ail-pk"><div><small>Used today</small><b>${P.used}</b></div><div><small>Daily limit</small><b>${esc(P.limit)}</b></div><div><small>Model</small><b>${esc(st.online_model || 'Offline only')}</b></div></div>
        ${st.message ? `<p class="ail-pmsg">${esc(st.message)}</p>` : ''}
        ${modeCard('online', 'Online', '#1B5E3F', `Uses ${esc(st.online_model || 'the AI model')} to understand free-form questions and explain the answer. Needs internet.`)}
        ${modeCard('offline', 'Offline', '#C27C0E', 'Answers fixed question types instantly from your data on the server — no AI call.')}`,
      foot: '<span class="ail-sp"></span><button class="btn btn-p" type="button" onclick="closeModal()">Got it</button>' });
  }

  // ── voice ────────────────────────────────────────────────────────────────
  function cleanupVoice() {
    try { if (V.rec && V.rec.state !== 'inactive') V.rec.stop(); } catch (_e) { /* already stopped */ }
    V.rec = null; V.chunks = [];
    if (V.stream) { try { V.stream.getTracks().forEach(t => t.stop()); } catch (_e) { /* ignore */ } }
    V.stream = null;
  }
  function mergeTranscript(text) {
    const t = String(text || '').trim();
    const inp = $('aiInput');
    if (!t || !inp) return;
    const cur = inp.value.trim();
    inp.value = cur ? `${cur}${/[.?!]$/.test(cur) ? ' ' : '\n'}${t}` : t;
    grow(inp); inp.focus();
  }
  async function transcribe(blob) {
    V.busy = true; paintInput();
    const fd = new FormData();
    fd.append('file', blob, `ai-lookup-voice-${Date.now()}.webm`);
    try {
      const res = await fetch('/api/ai/lookup/voice', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not transcribe this voice note.');
      mergeTranscript(data.transcript || '');
      say('Voice note added — check it and tap Ask');
    } catch (err) {
      say(err?.message || 'Could not transcribe this voice note.', 'error');
    } finally {
      V.busy = false; paintInput();
    }
  }
  async function toggleVoice() {
    if (V.rec && V.rec.state === 'recording') { try { V.rec.stop(); } catch (_e) { cleanupVoice(); V.busy = false; paintInput(); } return; }
    if (V.busy) return;
    if (!navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { say('Voice recording is not supported in this browser.', 'error'); return; }
    try {
      V.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      V.chunks = [];
      const rec = new MediaRecorder(V.stream);
      V.rec = rec;
      rec.ondataavailable = ev => { if (ev?.data?.size) V.chunks.push(ev.data); };
      rec.onstop = async () => {
        const blob = V.chunks.length ? new Blob(V.chunks, { type: rec.mimeType || 'audio/webm' }) : null;
        cleanupVoice();
        if (blob) await transcribe(blob);
        else { V.busy = false; paintInput(); }
      };
      rec.start();
      V.busy = true;
      paintInput();
    } catch (err) {
      cleanupVoice(); V.busy = false; paintInput();
      say(err?.message || 'Microphone permission is required for voice input.', 'error');
    }
  }

  const api_ = { areaOf, areaMeta, parseAnswer, plainText, planInfo, modeBlock, pickMode, modeLine, followUps, dayLabel, filterHistory, rewriteQuestion, SUGGESTIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api_;
  root.AiLookupUi = api_;
  Object.assign(root, { loadAiLookup });
})(typeof window !== 'undefined' ? window : globalThis);
