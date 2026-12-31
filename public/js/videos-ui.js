/* Videos page redesign (VideoLib). Loads AFTER videos.js and replaces its page, player-shell and
   settings renderers. All playback, progress, publishing and prepare logic stays in videos.js. */
(function () {
  'use strict';
  const root = window;
  if (typeof root.renderVideosPage !== 'function') return;

  const esc = (v) => (typeof escHtml === 'function' ? escHtml(v) : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const arg = (v) => esc(JSON.stringify(v ?? ''));
  const num = (v) => Number(v || 0) || 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || `${one}s`)}`;
  const fmtTime = (s) => (typeof videoFormatTime === 'function' ? videoFormatTime(s) : String(Math.round(num(s))));
  const fmtBytes = (b) => (typeof videoLibraryFormatBytes === 'function' ? videoLibraryFormatBytes(b) : `${num(b)} B`);
  const isSeries = (v) => (typeof videoLibraryIsSeries === 'function' ? videoLibraryIsSeries(v) : String(v?.media_type || '') === 'series');
  const isAdmin = () => typeof _userRole !== 'undefined' && _userRole === 'admin';
  const normPath = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const baseName = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(p || '');

  const ui = { heroId: '', editKey: '', drafts: {} };

  /* ---------------------------------------------------------------- data helpers */
  function progressOf(v) { return v?.progress || null; }
  function hasResume(v) {
    const p = progressOf(v);
    return !!(p && num(p.current_seconds) > 0 && !p.is_completed);
  }
  function durationOf(v) {
    const p = progressOf(v);
    return num(p?.duration_seconds) || num(v?.runtime_minutes) * 60;
  }
  function percentOf(v) {
    const p = progressOf(v);
    const pct = num(p?.progress_percent);
    if (pct > 0) return Math.min(100, pct);
    const d = durationOf(v);
    return d > 0 ? Math.min(100, (num(p?.current_seconds) / d) * 100) : 0;
  }
  function leftLabel(v) {
    const d = durationOf(v);
    const c = num(progressOf(v)?.current_seconds);
    if (!(d > c)) return '';
    const left = Math.max(0, d - c);
    const h = Math.floor(left / 3600);
    const m = Math.max(1, Math.round((left % 3600) / 60));
    return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
  }
  function seriesIdFor(v) {
    const key = typeof videoLibrarySeriesKey === 'function' ? videoLibrarySeriesKey(v) : '';
    return key ? `series:${encodeURIComponent(key)}` : '';
  }
  function episodeTag(v) {
    const s = num(v?.season_number);
    const e = num(v?.episode_number);
    if (s && e) return `S${s} · E${e}`;
    if (e) return `E${e}`;
    return String(v?.season_label || '').trim();
  }
  function runtimeLabel(v) {
    const mins = num(v?.runtime_minutes) || Math.round(num(progressOf(v)?.duration_seconds) / 60);
    if (!(mins > 0)) return '';
    const h = Math.floor(mins / 60);
    return h ? `${h}h ${String(mins % 60).padStart(2, '0')}m` : `${mins}m`;
  }
  function themeFor(item) {
    try { return videoLibraryThemeFor(item) || {}; } catch (_e) { return {}; }
  }
  function artStyle(item) {
    const poster = String(item?.poster_stream_url || '').trim();
    if (poster) return `background-image:url('${esc(poster)}')`;
    const t = themeFor(item);
    return t.bg ? `background:${esc(t.bg)}` : '';
  }
  function noPoster(item, title) {
    if (String(item?.poster_stream_url || '').trim()) return '';
    return `<div class="vlx-noposter"><em>${esc(themeFor(item).emoji || '🎬')}</em><b>${esc(title)}</b></div>`;
  }
  function seriesGroups(list) {
    try { return videoLibrarySeriesGroups(list) || []; } catch (_e) { return []; }
  }
  function scopedVideos() {
    // Search + genre applied, media filter ignored: used for the chip counts.
    const saved = _videoLibraryMediaFilter;
    try {
      _videoLibraryMediaFilter = 'all';
      return videoLibraryFilteredVideos();
    } finally {
      _videoLibraryMediaFilter = saved;
    }
  }
  function continueList(list) {
    const seen = new Set();
    return list
      .filter(hasResume)
      .sort((a, b) => new Date(progressOf(b)?.updated_at || 0).getTime() - new Date(progressOf(a)?.updated_at || 0).getTime())
      .filter((v) => {
        const key = isSeries(v) ? `s:${seriesIdFor(v)}` : `m:${v.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 12);
  }
  function openTarget(v) {
    if (isSeries(v)) {
      const sid = seriesIdFor(v);
      if (sid) return openVideoLibraryDetail(sid, { targetEpisodeId: String(v.id) });
    }
    return openVideoLibraryDetail(v.id);
  }
  function seriesResumeEntry(group) {
    const entries = Array.isArray(group?.entries) ? group.entries : [];
    return entries.filter(hasResume)
      .sort((a, b) => new Date(progressOf(b)?.updated_at || 0).getTime() - new Date(progressOf(a)?.updated_at || 0).getTime())[0] || null;
  }

  /* ---------------------------------------------------------------- hero */
  function pickHero(continueItems, movies, groups) {
    const pool = [...groups, ...movies];
    if (continueItems.length) {
      const v = continueItems[0];
      if (isSeries(v)) {
        const g = groups.find((x) => x.id === seriesIdFor(v));
        if (g) return { item: g, episode: v, resume: true };
      }
      return { item: v, episode: v, resume: true };
    }
    if (!pool.length) return null;
    let item = pool.find((x) => String(x.id) === ui.heroId);
    if (!item) {
      const withPoster = pool.filter((x) => String(x.poster_stream_url || '').trim());
      const src = withPoster.length ? withPoster : pool;
      item = src[Math.floor(Math.random() * src.length)];
      ui.heroId = String(item.id);
    }
    const episode = item.entries ? (seriesResumeEntry(item) || item.entries[0]) : item;
    return { item, episode, resume: false };
  }

  function heroHTML(hero) {
    if (!hero) return '';
    const { item, episode, resume } = hero;
    const series = !!item.entries;
    const title = item.title || item.catalog_title || 'Untitled';
    const chips = [];
    if (episode?.quality_label) chips.push(episode.quality_label);
    if (series) chips.push(plural(num(item.season_count) || 1, 'season'), plural(num(item.episode_count), 'episode'));
    else {
      if (runtimeLabel(item)) chips.push(runtimeLabel(item));
      if (num(item.size_bytes)) chips.push(fmtBytes(item.size_bytes));
    }
    if (item.release_year) chips.push(String(item.release_year));
    const canResume = resume && hasResume(episode);
    const resumeBar = canResume ? `
      <div class="vlx-resume">
        <div class="vlx-resume-l"><span>Stopped at <b class="vlx-m">${esc(fmtTime(progressOf(episode).current_seconds))}</b>${series && episodeTag(episode) ? ` · ${esc(episodeTag(episode))}` : ''}</span><span class="vlx-m">${esc(leftLabel(episode))}</span></div>
        <div class="vlx-bar"><i style="width:${percentOf(episode).toFixed(1)}%"></i></div>
      </div>` : '';
    return `
      <section class="vlx-hero" style="${artStyle(item)}" aria-label="Featured title">
        <div class="vlx-hero-copy">
          <div class="vlx-tagrow"><span class="vlx-tag">${canResume ? 'CONTINUE WATCHING' : 'IN YOUR LIBRARY'}</span>${chips.map((c) => `<span class="vlx-chip vlx-m">${esc(c)}</span>`).join('')}</div>
          <h1>${esc(title)}</h1>
          ${item.synopsis ? `<p>${esc(item.synopsis)}</p>` : ''}
          ${resumeBar}
          <div class="vlx-hero-acts">
            <button type="button" class="vlx-play" onclick="vlxHeroPlay(false)">▶ ${canResume ? 'Resume' : 'Play'}</button>
            ${canResume ? '<button type="button" class="vlx-ghost" onclick="vlxHeroPlay(true)">↺ From start</button>' : ''}
            <button type="button" class="vlx-ghost" onclick="videoLibraryOpenRandom()">⤮ Shuffle</button>
          </div>
        </div>
        <button type="button" class="vlx-hero-poster" style="${artStyle(item)}" onclick="vlxHeroPlay(false)" aria-label="Play ${esc(title)}">
          ${noPoster(item, title)}<span class="vlx-ov">▶</span>
        </button>
      </section>`;
  }
  let lastHero = null;
  root.vlxHeroPlay = function (fromStart) {
    if (!lastHero) return;
    const { item, episode } = lastHero;
    if (fromStart && episode?.progress) {
      episode.progress.current_seconds = 0;
      episode.progress.is_completed = false;
    }
    if (item.entries) return openVideoLibraryDetail(item.id, episode ? { targetEpisodeId: String(episode.id) } : {});
    return openVideoLibraryDetail(item.id);
  };

  /* ---------------------------------------------------------------- cards */
  function wideCard(v, groups) {
    const series = isSeries(v);
    const group = series ? groups.find((g) => g.id === seriesIdFor(v)) : null;
    const art = group && !v.poster_stream_url ? group : v;
    const title = series ? (group?.title || v.catalog_title || v.title) : (v.title || 'Video');
    const sub = series ? [episodeTag(v), v.episode_label || ''].filter(Boolean).join(' · ') : [v.release_year, runtimeLabel(v)].filter(Boolean).join(' · ');
    return `
      <button type="button" class="vlx-wide" onclick="vlxOpen(${arg(v.id)})">
        <div class="vlx-wide-art" style="${artStyle(art)}">
          ${noPoster(art, title)}
          <span class="vlx-left vlx-m">${esc(leftLabel(v))}</span>
          <div class="vlx-bar"><i style="width:${percentOf(v).toFixed(1)}%"></i></div>
          <span class="vlx-ov">▶</span>
        </div>
        <div class="vlx-wide-t">${esc(title)}</div>
        <div class="vlx-wide-s">${esc(sub || `Stopped at ${fmtTime(progressOf(v)?.current_seconds)}`)}</div>
      </button>`;
  }
  function posterCard(item, kind) {
    const series = kind === 'series';
    const title = item.title || item.catalog_title || 'Untitled';
    const quality = series ? (item.entries?.find((e) => e.quality_label)?.quality_label || '') : (item.quality_label || '');
    const sub = series
      ? [item.release_year, plural(num(item.season_count) || 1, 'season'), plural(num(item.episode_count), 'ep')].filter(Boolean).join(' · ')
      : [item.release_year, runtimeLabel(item) || (num(item.size_bytes) ? fmtBytes(item.size_bytes) : '')].filter(Boolean).join(' · ');
    const pct = series ? (() => { const e = seriesResumeEntry(item); return e ? percentOf(e) : 0; })() : (hasResume(item) ? percentOf(item) : 0);
    return `
      <button type="button" class="vlx-pc" onclick="openVideoLibraryDetail(${arg(item.id)})" ${item.available === false ? 'title="File not available on server"' : ''}>
        <div class="vlx-pc-art" style="${artStyle(item)}">
          ${noPoster(item, title)}
          <span class="vlx-kind">${series ? 'Series' : 'Movie'}</span>
          ${quality ? `<span class="vlx-q vlx-m">${esc(quality)}</span>` : ''}
          ${item.poster_stream_url ? `<span class="vlx-pc-name">${esc(title)}</span>` : ''}
          ${pct > 0 ? `<div class="vlx-bar"><i style="width:${pct.toFixed(1)}%"></i></div>` : ''}
        </div>
        <div class="vlx-pc-t">${esc(title)}</div>
        <div class="vlx-pc-s">${esc(sub || (series ? 'Series' : 'Movie'))}</div>
      </button>`;
  }
  root.vlxOpen = function (id) {
    const all = Array.isArray(_videoLibraryData?.videos) ? _videoLibraryData.videos : [];
    const v = all.find((x) => String(x.id) === String(id));
    if (v) openTarget(v);
  };

  function emptyBox(title, sub, cta) {
    return `<div class="vlx-empty"><b>${esc(title)}</b><span>${esc(sub)}</span>${cta || ''}</div>`;
  }
  const settingsCta = (label) => (isAdmin() ? `<button type="button" class="vlx-gbtn" onclick="showVideoLibrarySettingsModal()">⚙ ${esc(label || 'Open settings')}</button>` : '');

  /* ---------------------------------------------------------------- page */
  function topBar(settings) {
    return `
      <header class="vlx-top">
        <div class="vlx-brand"><i>▶</i>${esc(settings.library_title && settings.library_title !== 'Video Library' ? settings.library_title : 'VideoLib')}</div>
        <label class="vlx-search"><span aria-hidden="true">⌕</span><input id="videoLibrarySearchInput" type="search" value="${esc(_videoLibrarySearch || '')}" placeholder="Search movies, series, cast…" oninput="setVideoLibrarySearch(this.value)" aria-label="Search library" autocomplete="off"></label>
        <button type="button" class="vlx-ibtn" onclick="loadVideosPage()" title="Refresh library" aria-label="Refresh library">↻</button>
        ${isAdmin() ? '<button type="button" class="vlx-gbtn" onclick="showVideoLibrarySettingsModal()" title="Library settings" aria-label="Library settings">⚙<span class="vlx-gbtn-t">Library settings</span></button>' : ''}
      </header>`;
  }

  function paint(main, settings, bodyHTML) {
    const body = document.getElementById('vlxBody');
    const brand = document.querySelector('.vlx-page .vlx-brand');
    if (body && brand && main.contains(body)) {
      // Keep the top bar (and the focused search box) in place; repaint only the library.
      const fresh = document.createElement('div');
      fresh.innerHTML = topBar(settings);
      brand.innerHTML = fresh.querySelector('.vlx-brand').innerHTML;
      const input = document.getElementById('videoLibrarySearchInput');
      if (input && document.activeElement !== input && input.value !== String(_videoLibrarySearch || '')) input.value = String(_videoLibrarySearch || '');
      body.innerHTML = bodyHTML;
      return;
    }
    main.innerHTML = `<div class="tab-content"><div class="vlx-page">${topBar(settings)}<div id="vlxBody">${bodyHTML}</div></div></div>`;
  }

  function renderVideosPageVlx() {
    const main = document.getElementById('main');
    if (!main) return;
    const settings = _videoLibraryData?.settings || {};
    if (_videoLibraryLoading) {
      paint(main, settings, `<div style="padding:22px;display:flex;flex-direction:column;gap:14px"><div class="vlx-skel" style="height:240px"></div>
        <div class="vlx-grid">${'<div class="vlx-skel" style="aspect-ratio:2/3"></div>'.repeat(6)}</div></div>`);
      return;
    }
    const allVideos = Array.isArray(_videoLibraryData?.videos) ? _videoLibraryData.videos : [];
    let body = '';
    if (!_videoLibraryData?.configured) {
      body = `<div class="vlx-empty big"><b>Library not set up yet</b><span>${esc(_videoLibraryData?.message || (isAdmin() ? 'Choose a videos folder and publish movies or series.' : 'An admin has not published any videos yet.'))}</span>${settingsCta()}</div>`;
    } else if (_videoLibraryData?.root_exists === false) {
      body = `<div class="vlx-empty big"><b>Videos folder not found</b><span>${esc(_videoLibraryData?.message || 'The configured folder is missing on the server.')}</span>${settingsCta()}</div>`;
    } else {
      body = libraryHTML(allVideos, settings);
    }
    const engine = _videoLibraryData?.subtitle_engine || {};
    const note = (!engine.available && engine.message && isAdmin()) ? `<div class="vlx-note">${esc(engine.message)}</div>` : '';
    paint(main, settings, body + note);
  }

  function libraryHTML(allVideos, settings) {
    const scoped = scopedVideos();
    const filtered = videoLibraryFilteredVideos();
    const scopedMovies = scoped.filter((v) => !isSeries(v));
    const scopedGroups = seriesGroups(scoped);
    const movies = filtered.filter((v) => !isSeries(v));
    const groups = seriesGroups(filtered);
    const cont = continueList(filtered);
    const filter = _videoLibraryMediaFilter;
    const query = String(_videoLibrarySearch || '').trim();
    const hero = (!query && filtered.length) ? pickHero(cont, movies, groups) : null;
    lastHero = hero;
    let genres = [];
    try { genres = (videoLibraryGenreStats(allVideos) || []).map((g) => g.name || g.genre || g.label || g).filter((g) => typeof g === 'string'); } catch (_e) { genres = []; }
    const chip = (key, label, count) => `<button type="button" class="vlx-fchip ${filter === key ? 'is-on' : ''}" onclick="setVideoLibraryMediaFilter('${key}')">${label} <span class="vlx-m">${count}</span></button>`;
    const stats = isAdmin()
      ? `${plural(allVideos.length, 'file')} · ${settings.videos_root_path ? baseName(settings.videos_root_path) : 'no root'}`
      : plural(allVideos.length, 'title');
    const fbar = `
      <div class="vlx-fbar">
        ${chip('all', 'All', scopedMovies.length + scopedGroups.length)}
        ${chip('movie', 'Movies', scopedMovies.length)}
        ${chip('series', 'Series', scopedGroups.length)}
        ${genres.length > 1 ? `<select class="vlx-genre" onchange="setVideoLibraryGenreFilter(this.value)" aria-label="Genre"><option value="all">All genres</option>${genres.map((g) => `<option value="${esc(g)}" ${String(_videoLibraryGenreFilter) === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>` : ''}
        <span class="vlx-stats vlx-m" title="${esc(isAdmin() ? settings.videos_root_path || '' : '')}">${esc(stats)}</span>
      </div>`;
    if (!filtered.length) {
      const msg = query ? `Nothing matches “${query}”.` : 'No titles in this view.';
      return `${fbar}<div class="vlx-empty big"><b>No matches</b><span>${esc(msg)}</span>${query ? '<button type="button" class="vlx-gbtn" onclick="setVideoLibrarySearch(\'\')">Clear search</button>' : settingsCta()}</div>`;
    }
    const rows = [];
    if (cont.length) {
      rows.push(`<section data-row="continue"><div class="vlx-row-h"><h2>Continue watching</h2><span class="vlx-m">${cont.length}</span></div><div class="vlx-cw">${cont.map((v) => wideCard(v, groups)).join('')}</div></section>`);
    }
    if (filter !== 'series') {
      rows.push(`<section data-row="movies"><div class="vlx-row-h"><h2>Movies</h2><span class="vlx-m">${movies.length}</span></div>${movies.length
        ? `<div class="vlx-grid">${movies.map((m) => posterCard(m, 'movie')).join('')}</div>`
        : emptyBox('No movies yet', isAdmin() ? 'Publish a folder as Movie in Library settings.' : 'Movies will appear here once published.', settingsCta())}</section>`);
    }
    if (filter !== 'movie') {
      rows.push(`<section data-row="series"><div class="vlx-row-h"><h2>Series</h2><span class="vlx-m">${groups.length}</span></div>${groups.length
        ? `<div class="vlx-grid">${groups.map((g) => posterCard(g, 'series')).join('')}</div>`
        : emptyBox('No series yet', isAdmin() ? 'Publish a folder with season sub-folders as Series.' : 'Series will appear here once published.', settingsCta())}</section>`);
    }
    return `${heroHTML(hero)}${fbar}<div class="vlx-rows">${rows.join('')}</div>`;
  }

  root.renderVideosPage = renderVideosPageVlx;

  /* ---------------------------------------------------------------- player modal decorations */
  let resumeChipTimer = null;
  function decoratePlayer() {
    const modal = document.getElementById('modalContent');
    if (!modal) return;
    const shell = modal.querySelector('.video-detail-shell');
    if (!shell) {
      modal.classList.remove('vlx-player-modal');
      return;
    }
    modal.classList.add('vlx-player-modal');
    const aside = shell.querySelector('.video-detail-side');
    if (aside && isAdmin() && !aside.querySelector('.vlx-editbtn')) {
      const title = shell.querySelector('.video-detail-title')?.textContent || '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vlx-editbtn';
      btn.textContent = '✎ Edit details & poster';
      btn.addEventListener('click', () => root.vlxEditFromPlayer(title));
      aside.appendChild(btn);
    }
    const player = shell.querySelector('#videoLibraryPlayer');
    const frame = shell.querySelector('.video-detail-frame');
    if (player && frame && player.dataset.vlxChip !== '1') {
      player.dataset.vlxChip = '1';
      let video = null;
      try { video = videoLibrarySelectedVideo(); } catch (_e) { video = null; }
      const at = num(video?.progress?.current_seconds);
      if (video && at > 5 && !video.progress?.is_completed) {
        const chip = document.createElement('div');
        chip.className = 'vlx-resumechip';
        chip.innerHTML = `<span>Resuming from <b class="vlx-m">${esc(fmtTime(at))}</b></span><button type="button" class="b" data-act="start">Start over</button><button type="button" class="a" data-act="ok">OK</button>`;
        chip.addEventListener('click', (e) => {
          const act = e.target?.dataset?.act;
          if (!act) return;
          if (act === 'start') { try { videoPlayerSeekTo(0); } catch (_e) { /* ignore */ } }
          chip.remove();
        });
        frame.appendChild(chip);
        clearTimeout(resumeChipTimer);
        resumeChipTimer = setTimeout(() => chip.remove(), 9000);
      }
    }
  }
  function watchModal() {
    const modal = document.getElementById('modalContent');
    if (!modal || modal.dataset.vlxWatch === '1') return;
    modal.dataset.vlxWatch = '1';
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; decoratePlayer(); });
    }).observe(modal, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchModal);
  else watchModal();

  root.vlxEditFromPlayer = function (title) {
    const t = String(title || '').trim().toLowerCase();
    const after = () => {
      _videoAdminPanelState.activeTab = 'published';
      const grouped = videoAdminPublishedGroups(_videoAdminPanelState.publishedItems || []);
      const match = [...grouped.series, ...grouped.movies].find((g) => String(g.title || '').trim().toLowerCase() === t);
      ui.editKey = match ? videoAdminPublishedKey(match) : '';
    };
    try { closeVideoLibraryDetail(); } catch (_e) { /* ignore */ }
    setTimeout(() => openSettings(after), 260);
  };

  /* ---------------------------------------------------------------- settings modal */
  function settingsOpen() {
    const modal = document.getElementById('modalContent');
    const overlay = document.getElementById('modalOverlay');
    return !!(modal && overlay && overlay.style.display !== 'none' && modal.classList.contains('vlx-set-modal'));
  }
  function captureDrafts() {
    ['videoAdminLibraryTitle', 'videoAdminDefaultRoot', 'videoAdminBrowsePath', 'videoAdminFolderTitle'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) ui.drafts[id] = el.value;
    });
    if (ui.editKey) {
      ['vlxEditTitle', 'vlxEditYear', 'vlxEditDesc'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) ui.drafts[`${id}:${ui.editKey}`] = el.value;
      });
    }
  }
  const draft = (id, fallback) => (Object.prototype.hasOwnProperty.call(ui.drafts, id) ? ui.drafts[id] : fallback);

  function openSettings(afterLoad) {
    if (!isAdmin()) {
      toast('Only admins can change video settings.', 'error');
      return;
    }
    ui.drafts = {};
    root.__modalClassName = 'modal-wide video-settings-modal vlx-set-modal';
    openModal(modalTitle(), '<div class="vlx-set"><div class="vlx-empty2">Loading library settings…</div></div>');
    loadVideoAdminPanel().then(() => {
      _videoAdminPanelState.activeTab = 'setup';
      if (typeof afterLoad === 'function') afterLoad();
      renderPanel(true);
      if (_videoAdminPanelState.activeTab === 'published') videoAdminRefreshPrepareStatuses(true).catch(() => {});
    }).catch((error) => {
      toast(error?.message || 'Could not load video admin panel.', 'error');
      closeModal();
    });
  }
  function modalTitle() {
    return '<span class="vlx-mh"><span class="vlx-mh-ic">⚙</span><span><b>Library settings</b><small>Choose folders, publish movies and series, manage what\'s live</small></span></span>';
  }

  function publishedIndex() {
    const grouped = videoAdminPublishedGroups(Array.isArray(_videoAdminPanelState.publishedItems) ? _videoAdminPanelState.publishedItems : []);
    const map = new Map();
    [...grouped.series, ...grouped.movies].forEach((g) => {
      const k = normPath(g.source_root_path);
      if (k && !map.has(k)) map.set(k, g);
    });
    return { grouped, map };
  }

  function progressBar(message, percent) {
    const p = Math.max(4, Math.min(100, num(percent)));
    return `<div class="vlx-prog"><div><b>${esc(message || 'Working…')}</b><span class="vlx-m">${Math.round(num(percent))}%</span></div><div class="t"><i style="width:${p}%"></i></div></div>`;
  }

  function treeNode(node, depth, pub) {
    if (!node) return '';
    const st = _videoAdminPanelState;
    const path = String(node.absolute_path || '').trim();
    const expanded = String(st.expandedFolderPath || '') === path;
    const selected = String(st.selectedFolderPath || '') === path;
    const d = st.folderDrafts?.[path] || null;
    const mode = String(d?.mode || '').toLowerCase();
    const publishing = String(st.publishingFolderPath || '') === path;
    const files = num(node.video_file_count);
    const subs = num(node.folder_count);
    const published = pub.map.get(normPath(path)) || null;
    const isEmpty = files === 0 && subs === 0;
    const children = Array.isArray(node.children) ? node.children : [];
    const showKids = !(expanded && mode === 'series') && children.length;
    let editor = '';
    if (expanded && d) {
      const title = draft('videoAdminFolderTitle', d.title || (typeof cleanCatalogLabel === 'function' ? cleanCatalogLabel(node.name) : node.name));
      const seasons = Array.isArray(d.seasons) ? d.seasons : [];
      editor = `<div class="vlx-editor">
        ${publishing ? progressBar(st.publishingMessage || 'Publishing…', st.publishingPercent) : ''}
        <label class="vlx-f">${mode === 'series' ? 'Series name' : 'Movie name'}<input id="videoAdminFolderTitle" value="${esc(title)}" placeholder="${mode === 'series' ? 'Series title' : 'Movie title'}"></label>
        ${mode === 'series' ? `<div class="vlx-f">Seasons found (tap to include / skip)</div><div class="vlx-seasons">${seasons.length
          ? seasons.map((s, i) => `<button type="button" class="vlx-season ${s.included ? 'is-on' : ''}" onclick="videoAdminToggleFolderSeason(${i})" title="${esc(s.path || '')}">${s.included ? '✓' : '○'} ${esc(s.displayLabel || s.name || `Season ${i + 1}`)}</button>`).join('')
          : '<span class="vlx-sub">No season folders: files in this folder publish as Season 1.</span>'}</div>` : ''}
      </div>`;
    }
    return `
      <div class="vlx-node">
        <div class="vlx-trow ${expanded || selected ? 'is-on' : ''}" style="padding-left:${12 + depth * 16}px">
          <button type="button" class="vlx-tname" onclick="videoAdminSelectFolder(${arg(path)})" title="${esc(path)}"><i>${depth === 0 ? '📂' : '📁'}</i><b>${esc(node.name || baseName(path) || 'Folder')}</b></button>
          <span class="vlx-cnt vlx-m ${files ? '' : 'zero'}">${files} file${files === 1 ? '' : 's'}</span>
          ${subs ? `<span class="vlx-sub">${plural(subs, 'folder')}</span>` : ''}
          ${published ? `<span class="vlx-pub">PUBLISHED · ${esc(String(published.kind || '').toUpperCase())}</span>` : ''}
          <div class="vlx-tacts">
            <div class="vlx-seg" role="group" aria-label="Publish as">
              <button type="button" class="${expanded && mode === 'movie' ? 'is-on' : ''}" onclick="videoAdminOpenFolder(${arg(path)}, 'movie')" ${publishing ? 'disabled' : ''}>Movie</button>
              <button type="button" class="${expanded && mode === 'series' ? 'is-on' : ''}" onclick="videoAdminOpenFolder(${arg(path)}, 'series')" ${publishing ? 'disabled' : ''}>Series</button>
            </div>
            ${isEmpty
              ? '<button type="button" class="vlx-btn sm" disabled>Empty</button>'
              : `<button type="button" class="vlx-btn sm p" onclick="videoAdminPublishFolder(${arg(path)})" ${(mode && !publishing) ? '' : 'disabled'} title="${mode ? '' : 'Choose Movie or Series first'}">${publishing ? 'Publishing…' : (published ? 'Republish' : 'Publish')}</button>`}
            ${published ? `<button type="button" class="vlx-btn sm d" onclick="videoAdminDeletePublished(${arg(published.item_ids)})">Unpublish</button>` : ''}
          </div>
        </div>
        ${editor}
        ${showKids ? `<div class="vlx-kids">${children.map((c) => treeNode(c, depth + 1, pub)).join('')}</div>` : ''}
      </div>`;
  }

  function suggestion(tree, pub) {
    if (!tree) return '';
    const kids = Array.isArray(tree.children) ? tree.children : [];
    const seasons = kids.filter((c) => /\bseason\s*\d+|\bs\d{1,2}\b/i.test(String(c?.name || '')));
    const path = String(tree.absolute_path || '').trim();
    if (seasons.length < 2 || pub.map.has(normPath(path))) return '';
    const st = _videoAdminPanelState;
    if (String(st.expandedFolderPath || '') === path && String(st.folderDrafts?.[path]?.mode || '') === 'series') return '';
    const name = tree.name || baseName(path);
    return `<div class="vlx-suggest">✨ <span>Looks like <b>${seasons.length} seasons</b> of “${esc(name)}”</span><button type="button" class="vlx-btn sm p" onclick="videoAdminOpenFolder(${arg(path)}, 'series')">Publish as series</button></div>`;
  }

  function foldersPane(pub) {
    const st = _videoAdminPanelState;
    const s = st.settings || {};
    return `
      <div class="vlx-pane">
        <div class="vlx-fields">
          <label class="vlx-f">Library title<input id="videoAdminLibraryTitle" value="${esc(draft('videoAdminLibraryTitle', s.library_title || 'Video Library'))}" placeholder="Video Library"></label>
          <label class="vlx-f">Runtime root<input id="videoAdminDefaultRoot" class="vlx-m" value="${esc(draft('videoAdminDefaultRoot', s.videos_root_path || ''))}" placeholder="D:\\Videos"></label>
          <div class="vlx-f wide">Scan folder<div class="vlx-inrow"><input id="videoAdminBrowsePath" class="vlx-m" value="${esc(draft('videoAdminBrowsePath', st.browsePath || s.videos_root_path || ''))}" placeholder="D:\\Series\\Lost" onkeydown="if(event.key==='Enter'){event.preventDefault();videoAdminBrowsePath()}" aria-label="Scan folder"><button type="button" class="vlx-btn p lg" onclick="vlxScan(this)">Scan</button></div></div>
        </div>
        ${suggestion(st.browseTree, pub)}
        <div class="vlx-tree">
          <div class="vlx-tree-h">Folder tree<span class="vlx-m">${esc(st.browsePath || 'Scan a folder to see its structure')}</span></div>
          ${st.browseTree ? treeNode(st.browseTree, 0, pub) : '<div class="vlx-empty2">Enter a folder path and press Scan.</div>'}
        </div>
      </div>`;
  }

  function statusChip(status, loading) {
    if (!status) return loading ? '<span class="vlx-st">CHECKING…</span>' : '<span class="vlx-st">NOT PREPARED</span>';
    let label = '';
    try { label = videoAdminPrepareStatusLabel(status); } catch (_e) { label = status.is_ready ? 'Ready' : 'Not ready'; }
    let tone = 'muted';
    try { tone = videoAdminPrepareStatusTone(status); } catch (_e) { tone = status.is_ready ? 'ready' : 'muted'; }
    const cls = tone === 'ready' ? 'ok' : (tone === 'muted' ? '' : 'warn');
    if (tone === 'muted' && /not ready/i.test(label)) label = 'Not prepared';
    return `<span class="vlx-st vlx-m ${cls}">${esc(String(label).toUpperCase())}</span>`;
  }

  function publishedRow(item) {
    const st = _videoAdminPanelState;
    const series = String(item.kind || '') === 'series';
    const key = videoAdminPublishedKey(item);
    const stateKey = `item:${key}`;
    const ids = Array.isArray(item.item_ids) ? item.item_ids : [];
    const repId = num(item.representative_item_id);
    const preparing = String(st.preparingKey || '') === stateKey;
    const status = st.prepareStatusByKey?.[stateKey] || null;
    const canStop = num(status?.active_count) > 0 || num(status?.queued_count) > 0;
    const editing = ui.editKey === key;
    const title = item.title || 'Video';
    const seasons = Array.isArray(item.seasons) ? item.seasons : [];
    const meta = [series ? plural(seasons.length, 'season') : '', plural(num(item.file_count), 'file'), item.source_root_path || ''].filter(Boolean).join(' · ');
    const label = `Preparing ${title}`;
    return `
      <div class="vlx-pi">
        <div class="vlx-pirow">
          <div class="vlx-thumb" style="${item.poster_stream_url ? `background-image:url('${esc(item.poster_stream_url)}')` : ''}">${item.poster_stream_url ? '' : (series ? '📺' : '🎬')}</div>
          <div class="vlx-picopy">
            <div class="vlx-pit">${esc(title)}<span class="vlx-pik">${series ? 'Series' : 'Movie'}</span>${statusChip(status, st.prepareStatusLoading)}</div>
            <div class="vlx-pim vlx-m" title="${esc(item.source_root_path || '')}">${esc(meta)}</div>
          </div>
          <div class="vlx-piacts">
            <button type="button" class="vlx-btn sm" onclick="videoAdminPrepareItems(${arg(ids)}, [], ${arg(stateKey)}, ${arg(label)})" ${preparing ? 'disabled' : ''}>${preparing ? 'Preparing…' : (status?.is_ready ? 'Re-prepare' : 'Prepare')}</button>
            ${canStop ? `<button type="button" class="vlx-btn sm d" onclick="videoAdminCancelPrepareItems(${arg(ids)}, [], ${arg(stateKey)}, ${arg(title)})">Stop</button>` : ''}
            <button type="button" class="vlx-btn sm ${editing ? 'p' : ''}" onclick="vlxToggleEdit(${arg(key)})">${editing ? 'Close' : 'Edit'}</button>
            <button type="button" class="vlx-btn sm d" onclick="videoAdminDeletePublished(${arg(ids)})" ${preparing ? 'disabled' : ''}>Remove</button>
          </div>
        </div>
        ${preparing ? `<div class="vlx-pedit">${progressBar(st.preparingMessage || 'Preparing…', st.preparingPercent)}</div>` : ''}
        ${editing ? editBlock(item, key, series, repId, seasons) : ''}
      </div>`;
  }

  function editBlock(item, key, series, repId, seasons) {
    const st = _videoAdminPanelState;
    const rep = (st.publishedItems || []).find((x) => num(x.id) === repId) || {};
    const t = draft(`vlxEditTitle:${key}`, item.title || rep.display_title || '');
    const y = draft(`vlxEditYear:${key}`, rep.release_year ? String(rep.release_year) : '');
    const ds = draft(`vlxEditDesc:${key}`, rep.synopsis || '');
    const seasonRows = series && seasons.length ? `<div class="vlx-f">Seasons</div><div class="vlx-srows">${seasons.map((season) => seasonRow(item, key, season)).join('')}</div>` : '';
    return `
      <div class="vlx-pedit">
        <div class="vlx-pedit-top">
          <button type="button" class="vlx-pedit-poster" style="${item.poster_stream_url ? `background-image:url('${esc(item.poster_stream_url)}')` : ''}" onclick="document.getElementById('videoAdminPublishedPosterUpload_${repId}').click()" title="Upload poster">${item.poster_stream_url ? '' : '＋ Upload poster'}</button>
          <input id="videoAdminPublishedPosterUpload_${repId}" type="file" accept="image/*" hidden onchange="videoAdminUploadPublishedPoster('series', ${repId})">
          <div class="vlx-pedit-fields">
            <label class="vlx-f">Title<input id="vlxEditTitle" value="${esc(t)}"></label>
            <label class="vlx-f">Year<input id="vlxEditYear" class="vlx-m" inputmode="numeric" maxlength="4" value="${esc(y)}" placeholder="2004"></label>
            <label class="vlx-f wide">Description<textarea id="vlxEditDesc" rows="3" placeholder="Short synopsis shown on the player">${esc(ds)}</textarea></label>
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="vlx-btn sm" onclick="vlxToggleEdit(${arg(key)})">Cancel</button><button type="button" class="vlx-btn sm p" onclick="vlxSaveEdit(${arg(key)}, this)">Save details</button></div>
        ${seasonRows}
      </div>`;
  }

  function seasonRow(item, key, season) {
    const st = _videoAdminPanelState;
    const sk = String(season?.season_key || '');
    const prepKey = `season:${key}:${sk}`;
    const accessKey = `season-access:${key}:${sk}`;
    const srcId = num(season?.source_item_id);
    const safe = sk.replace(/[^a-z0-9_-]/gi, '_');
    const preparing = String(st.preparingKey || '') === prepKey;
    const saving = String(st.seasonAccessSavingKey || '') === accessKey;
    const status = st.prepareStatusByKey?.[prepKey] || null;
    const canStop = num(status?.active_count) > 0 || num(status?.queued_count) > 0;
    const fileIds = Array.isArray(season?.file_ids) ? season.file_ids : [];
    const files = Array.isArray(season?.files) ? season.files : [];
    const lbl = String(season?.season_label || 'Season');
    const sn = String(season?.season_number || '');
    return `
      <div class="vlx-srow">
        <b>${esc(lbl)}</b>${statusChip(status, st.prepareStatusLoading)}${season?.is_paid ? '<span class="vlx-st paid">PAID</span>' : ''}
        <span class="vlx-pim">${plural(fileIds.length, 'episode')}</span>
        <button type="button" class="vlx-btn sm" onclick="document.getElementById('videoAdminPublishedSeasonPosterUpload_${srcId}_${safe}').click()" ${saving ? 'disabled' : ''}>Poster</button>
        <input id="videoAdminPublishedSeasonPosterUpload_${srcId}_${safe}" type="file" accept="image/*" hidden onchange="videoAdminUploadPublishedPoster('season', ${srcId}, ${arg(sk)}, ${arg(lbl)}, ${arg(sn)})">
        <button type="button" class="vlx-btn sm ${season?.is_paid ? 'd' : ''}" onclick="videoAdminTogglePublishedSeasonPaid(${srcId}, ${arg(sk)}, ${arg(lbl)}, ${arg(sn)}, ${season?.is_paid ? 'false' : 'true'}, ${arg(accessKey)})" ${saving ? 'disabled' : ''}>${saving ? 'Saving…' : (season?.is_paid ? 'Mark free' : 'Mark paid')}</button>
        <button type="button" class="vlx-btn sm" onclick="videoAdminPrepareItems([], ${arg(fileIds)}, ${arg(prepKey)}, ${arg(`Preparing ${lbl}`)})" ${preparing || !fileIds.length || saving ? 'disabled' : ''}>${!fileIds.length ? 'Empty' : (preparing ? 'Preparing…' : (status?.is_ready ? 'Re-prepare' : 'Prepare'))}</button>
        ${canStop ? `<button type="button" class="vlx-btn sm d" onclick="videoAdminCancelPrepareItems([], ${arg(fileIds)}, ${arg(prepKey)}, ${arg(lbl)})">Stop</button>` : ''}
      </div>
      ${preparing ? progressBar(st.preparingMessage || 'Preparing…', st.preparingPercent) : ''}
      ${files.length ? `<details class="vlx-eps"><summary class="vlx-sub" style="cursor:pointer;padding:2px 0">${plural(files.length, 'episode')} · manage</summary>${files.map((f) => {
        const deleting = num(st.deletingEpisodeId) === num(f?.id);
        const et = String(f?.episode_label || '').trim() || (typeof prettyVideoTitle === 'function' ? prettyVideoTitle(String(f?.filename || 'Episode')) : String(f?.filename || 'Episode'));
        return `<div class="vlx-ep"><span>${esc(et)}</span><small class="vlx-m">${num(f?.episode_number) ? `E${num(f.episode_number)}` : ''}${f?.size_bytes ? ` · ${esc(fmtBytes(f.size_bytes))}` : ''}</small><button type="button" class="vlx-btn sm d" onclick="videoAdminDeleteEpisode(${num(f?.id)}, ${arg(et)})" ${deleting || preparing || saving ? 'disabled' : ''}>${deleting ? 'Deleting…' : 'Delete'}</button></div>`;
      }).join('')}</details>` : ''}`;
  }

  function publishedPane(pub) {
    const st = _videoAdminPanelState;
    const all = [...pub.grouped.series, ...pub.grouped.movies];
    const allIds = [...new Set(all.flatMap((g) => g.item_ids || []))];
    const preparingAll = String(st.preparingKey || '') === 'item:__all__';
    const readyCount = all.filter((g) => st.prepareStatusByKey?.[`item:${videoAdminPublishedKey(g)}`]?.is_ready).length;
    return `
      <div class="vlx-pane">
        <div class="vlx-psum"><span><b>${pub.grouped.movies.length}</b> movies · <b>${pub.grouped.series.length}</b> series · <b class="vlx-m">${readyCount}/${all.length}</b> ready to play</span>
          ${all.length ? `<button type="button" class="vlx-btn sm p" onclick="videoAdminPrepareItems(${arg(allIds)}, [], 'item:__all__', 'Preparing all titles')" ${preparingAll ? 'disabled' : ''}>${preparingAll ? 'Preparing…' : 'Prepare all'}</button>` : ''}
        </div>
        ${preparingAll ? progressBar(st.preparingMessage || 'Preparing…', st.preparingPercent) : ''}
        ${all.length ? `<div class="vlx-plist">${all.map(publishedRow).join('')}</div>` : '<div class="vlx-empty2">Nothing is published yet. Scan a folder in Folders and publish it.</div>'}
      </div>`;
  }

  function maintPane() {
    return `
      <div class="vlx-pane"><div class="vlx-maint">
        <div class="vlx-mrow"><i>↻</i><div><b>Refresh library</b><small>Reload published titles and playback readiness.</small></div><button type="button" class="vlx-btn sm" onclick="vlxRefreshAll(this)">Refresh</button></div>
        <div class="vlx-mrow"><i>🧹</i><div><b>Clean cache</b><small>Delete prepared playback files no longer needed.</small></div><button type="button" class="vlx-btn sm" onclick="videoAdminPrunePreparedCache()">Clean cache</button></div>
        <div class="vlx-mrow danger"><i>⚠</i><div><b>Clear all published</b><small>Unpublish every title. Real video files are not deleted.</small></div><button type="button" class="vlx-btn sm dd" onclick="videoAdminClearPublished()">Clear all</button></div>
      </div></div>`;
  }

  function renderPanel(force) {
    if (!force && !settingsOpen()) return;
    const modal = document.getElementById('modalContent');
    const overlay = document.getElementById('modalOverlay');
    const keepModal = modal ? modal.scrollTop : 0;
    const keepOverlay = overlay ? overlay.scrollTop : 0;
    const active = document.activeElement;
    const focusId = active && active.id && modal?.contains(active) ? active.id : '';
    const selStart = focusId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    if (settingsOpen()) captureDrafts();
    const st = _videoAdminPanelState;
    const tab = ['published', 'maint'].includes(st.activeTab) ? st.activeTab : 'setup';
    const pub = publishedIndex();
    const count = pub.grouped.series.length + pub.grouped.movies.length;
    const tabBtn = (key, label, extra) => `<button type="button" role="tab" aria-selected="${tab === key}" class="${tab === key ? 'is-on' : ''}" onclick="videoAdminSwitchTab('${key}')">${label}${extra || ''}</button>`;
    const pane = tab === 'published' ? publishedPane(pub) : (tab === 'maint' ? maintPane() : foldersPane(pub));
    root.__modalClassName = 'modal-wide video-settings-modal vlx-set-modal';
    openModal(modalTitle(), `
      <div class="vlx-set">
        <div class="vlx-tabs" role="tablist">${tabBtn('setup', '📁 Folders')}${tabBtn('published', '✓ Published', ` <span class="vlx-m">${count}</span>`)}${tabBtn('maint', '🛠 Maintenance')}</div>
        ${pane}
        <div class="vlx-foot">${tab === 'setup' ? '<small>Title and root apply to the whole library.</small><button type="button" class="vlx-btn" onclick="vlxSaveSettings(this)">Save settings</button>' : '<small></small>'}<button type="button" class="vlx-btn p" onclick="closeModal()">Done</button></div>
      </div>`);
    if (modal) modal.scrollTop = keepModal;
    if (overlay) overlay.scrollTop = keepOverlay;
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (selStart != null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(selStart, selStart); } catch (_e) { /* ignore */ } }
      }
    }
  }

  root.renderVideoAdminPanel = function () { renderPanel(false); };
  root.showVideoLibrarySettingsModal = function () { openSettings(); };
  root.videoAdminSwitchTab = function (tab) {
    captureDrafts();
    const t = String(tab || 'setup');
    _videoAdminPanelState.activeTab = ['published', 'maint'].includes(t) ? t : 'setup';
    renderPanel(true);
    if (_videoAdminPanelState.activeTab === 'published') videoAdminRefreshPrepareStatuses(true).catch(() => {});
  };
  root.vlxScan = async function (btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Scanning…'; }
    try {
      await videoAdminBrowsePath();
    } catch (error) {
      toast(error?.message || 'Could not scan that folder.', 'error');
      renderPanel(false);
    }
  };
  root.vlxToggleEdit = function (key) {
    captureDrafts();
    ui.editKey = ui.editKey === key ? '' : String(key || '');
    renderPanel(false);
  };
  root.vlxSaveEdit = async function (key, btn) {
    const pub = publishedIndex();
    const group = [...pub.grouped.series, ...pub.grouped.movies].find((g) => videoAdminPublishedKey(g) === key);
    if (!group) return;
    const title = document.getElementById('vlxEditTitle')?.value?.trim() || '';
    const yearRaw = document.getElementById('vlxEditYear')?.value?.trim() || '';
    const synopsis = document.getElementById('vlxEditDesc')?.value?.trim() || '';
    if (!title) { toast('Enter a title.', 'error'); return; }
    if (yearRaw && !/^\d{4}$/.test(yearRaw)) { toast('Year must be 4 digits.', 'error'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    try {
      const items = (_videoAdminPanelState.publishedItems || []).filter((x) => (group.item_ids || []).includes(num(x.id)));
      for (const item of items) {
        const result = await api(`/api/admin/videos/catalog/${num(item.id)}`, {
          method: 'PUT',
          body: { ...item, display_title: title, release_year: yearRaw ? Number(yearRaw) : null, synopsis },
        });
        if (!result?.success) throw new Error(result?.error || 'Could not save details.');
      }
      Object.keys(ui.drafts).filter((k) => k.endsWith(`:${key}`)).forEach((k) => delete ui.drafts[k]);
      ui.editKey = '';
      await videoAdminRefreshPublished(false);
      renderPanel(false);
      loadVideosPage();
      toast('Details saved', 'success');
    } catch (error) {
      toast(error?.message || 'Could not save details.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Save details'; }
    }
  };
  root.vlxSaveSettings = async function (btn) {
    const prev = _videoAdminPanelState.settings || {};
    const payload = {
      ...prev,
      library_title: document.getElementById('videoAdminLibraryTitle')?.value?.trim() || prev.library_title || 'Video Library',
      videos_root_path: document.getElementById('videoAdminDefaultRoot')?.value?.trim() || prev.videos_root_path || '',
    };
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const result = await api('/api/admin/videos/settings', { method: 'PUT', body: payload });
    if (!result?.success) {
      toast(result?.error || 'Could not save video settings.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Save settings'; }
      return;
    }
    _videoAdminPanelState.settings = result.settings || payload;
    delete ui.drafts.videoAdminLibraryTitle;
    delete ui.drafts.videoAdminDefaultRoot;
    renderPanel(false);
    loadVideosPage();
    toast('Library settings saved', 'success');
  };
  root.vlxRefreshAll = async function (btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'Refreshing…'; }
    try {
      await videoAdminRefreshPublished(false);
      await loadVideosPage();
      renderPanel(false);
      toast('Library refreshed', 'success');
    } catch (error) {
      toast(error?.message || 'Could not refresh.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Refresh'; }
    }
  };

  /* ---------------------------------------------------------------- confirm-dialog based destructive actions */
  const ask = (message, opts) => (typeof confirmDialog === 'function'
    ? confirmDialog(esc(message), { icon: '⚠', tone: 'danger', cancelText: 'Cancel', ...opts })
    : Promise.resolve(window.confirm(message)));
  const freed = (r) => { const b = num(r?.cache_cleanup?.freed_bytes); return b > 0 ? ` and ${fmtBytes(b)} of stale cache was cleared` : ''; };

  root.videoAdminDeletePublished = async function (itemId) {
    const ids = (Array.isArray(itemId) ? itemId : [itemId]).map(num).filter((id) => id > 0);
    if (!ids.length) { toast('Published entry is invalid.', 'error'); return; }
    if (!(await ask('Remove this title from the library? The real video files are not deleted.', { title: 'Unpublish title?', confirmText: 'Remove' }))) return;
    const result = await api('/api/admin/videos/catalog/delete', { method: 'POST', body: { item_ids: ids } });
    if (!result?.success) { toast(result?.error || 'Could not remove the published entry.', 'error'); return; }
    await videoAdminRefreshPublished(false);
    await loadVideosPage();
    renderPanel(false);
    toast(`Published entry removed${freed(result)}`, 'success');
  };
  root.videoAdminDeleteEpisode = async function (fileId, label) {
    const id = num(fileId);
    if (!(id > 0)) { toast('Episode is invalid.', 'error'); return; }
    const name = String(label || '').trim() || 'this episode';
    if (!(await ask(`Delete ${name}? This also deletes the real video file from the server.`, { title: 'Delete episode?', confirmText: 'Delete file' }))) return;
    try {
      _videoAdminPanelState.deletingEpisodeId = id;
      renderPanel(false);
      const result = await api('/api/admin/videos/catalog/file-delete', { method: 'POST', body: { file_id: id } });
      if (!result?.success) { toast(result?.error || 'Could not delete the episode.', 'error'); return; }
      await videoAdminRefreshPublished(false);
      await loadVideosPage();
      toast(`Episode deleted from server${freed(result)}`, 'success');
    } finally {
      _videoAdminPanelState.deletingEpisodeId = 0;
      renderPanel(false);
    }
  };
  root.videoAdminClearPublished = async function () {
    if (!(await ask('Clear every published title? The real video files are not deleted.', { title: 'Clear all published?', confirmText: 'Clear all' }))) return;
    const ids = [...new Set((_videoAdminPanelState.publishedItems || []).map((x) => num(x?.id)).filter((id) => id > 0))];
    const result = await api('/api/admin/videos/catalog/delete', { method: 'POST', body: { item_ids: ids } });
    if (!result?.success) { toast(result?.error || 'Could not clear published entries.', 'error'); return; }
    _videoAdminPanelState.publishedItems = [];
    await loadVideosPage();
    renderPanel(false);
    toast(`Published library cleared${freed(result)}`, 'success');
  };

  // Re-render right away if videos.js already painted the page with the legacy layout.
  if (document.getElementById('main')?.querySelector('.videos-app-shell')) renderVideosPageVlx();
}());
