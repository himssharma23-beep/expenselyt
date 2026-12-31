// Renders the Videos (VideoLib) page with sample data in a headless browser: top bar, hero with resume, filter chips,
// Continue watching / Movies / Series rows, search, empty states, the restyled player modal and the Library settings
// modal (Folders tree + series suggestion, Published with edit, Maintenance, confirm dialogs) plus the phone layout.
// Usage: node scripts/test-videos-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

const svg = (c) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="${c}"/></svg>`)}`;
const now = Date.parse('2026-12-31T10:00:00Z');
const prog = (cur, dur, minsAgo) => ({ current_seconds: cur, duration_seconds: dur, progress_percent: (cur / dur) * 100, is_completed: false, updated_at: new Date(now - minsAgo * 60000).toISOString() });
const videos = [
  { id: 'm1', title: 'Inception', catalog_title: 'Inception', media_type: 'movie', release_year: 2010, quality_label: '1080p', runtime_minutes: 148, size_bytes: 2.4e9, synopsis: 'A thief who steals secrets through dreams.', genres: ['Sci-Fi'], poster_stream_url: svg('#334'), progress: prog(3600, 8880, 30), available: true },
  { id: 'm2', title: 'Arrival', catalog_title: 'Arrival', media_type: 'movie', release_year: 2016, quality_label: '4K', runtime_minutes: 116, size_bytes: 3.1e9, genres: ['Sci-Fi', 'Drama'], poster_stream_url: '', available: true },
  { id: 'm3', title: 'Heat', catalog_title: 'Heat', media_type: 'movie', release_year: 1995, quality_label: 'HD', runtime_minutes: 170, size_bytes: 1.9e9, genres: ['Crime'], poster_stream_url: svg('#433'), available: true },
];
for (let s = 1; s <= 2; s++) {
  for (let e = 1; e <= 3; e++) {
    videos.push({ id: `l${s}${e}`, title: `Lost S${s}E${e}`, catalog_title: 'Lost', series_title: 'Lost', media_type: 'series', season_number: s, season_label: `Season ${s}`, episode_number: e, episode_label: `Episode ${e}`, season_count: 2, episode_count: 6, release_year: 2004, quality_label: 'HD', size_bytes: 4e8, genres: ['Drama'], synopsis: 'Survivors of a plane crash on a mysterious island.', poster_stream_url: svg('#243'), progress: (s === 2 && e === 1) ? prog(1200, 2580, 5) : null, available: true });
  }
}
const library = { configured: true, root_exists: true, settings: { library_title: 'Video Library', videos_root_path: 'D:\\Videos' }, videos, message: '', subtitle_engine: { available: true, message: '' } };
const settings = { library_title: 'Video Library', videos_root_path: 'D:\\Videos', movies_root_path: 'D:\\Videos\\Movies', series_root_path: 'D:\\Videos\\Series', recursive_scan: true };
const published = [
  { id: 11, display_title: 'Inception', media_type: 'movie', source_root_path: 'D:\\Videos\\Inception', file_count: 1, release_year: 2010, synopsis: 'old', poster_stream_url: svg('#334'), genres: ['Sci-Fi'], files: [{ id: 101, filename: 'Inception.mkv' }] },
  { id: 12, display_title: 'Heat', media_type: 'movie', source_root_path: 'D:\\Videos\\Heat', file_count: 1, release_year: 1995, synopsis: '', files: [{ id: 102, filename: 'Heat.mkv' }] },
];
const tree = {
  name: 'Lost', absolute_path: 'D:\\Videos\\Lost', video_file_count: 0, folder_count: 3,
  children: [
    { name: 'Season 1', absolute_path: 'D:\\Videos\\Lost\\Season 1', video_file_count: 3, folder_count: 0, children: [] },
    { name: 'Season 2', absolute_path: 'D:\\Videos\\Lost\\Season 2', video_file_count: 3, folder_count: 0, children: [] },
    { name: 'Extras', absolute_path: 'D:\\Videos\\Lost\\Extras', video_file_count: 0, folder_count: 0, children: [] },
  ],
};

(async () => {
  const shotDir = process.argv[2] || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const html = fs.readFileSync('views/app.html', 'utf8');
  assert.ok(html.indexOf('/js/videos-ui.js') > html.indexOf('/js/videos.js'), 'videos-ui.js loads after videos.js');
  assert.ok(html.includes('/css/videos.css'));
  assert.ok(fs.readFileSync('scripts/build.js', 'utf8').includes('public/js/videos-ui.js'));

  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', (req) => (/^https?:/.test(req.url()) ? req.abort() : req.continue()));
    await page.setViewport({ width: 1366, height: 1000, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div class="overlay" id="modalOverlay" style="display:none" onclick="closeModal(event)"><div class="modal" id="modalContent"></div></div>');
    for (const css of ['app.css', 'videos.css']) await page.addStyleTag({ path: `public/css/${css}` });
    await page.addScriptTag({ content: 'var _userRole = "admin";' });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ content: `
      window.__lib=${JSON.stringify(library)};window.__set=${JSON.stringify(settings)};window.__pub=${JSON.stringify(published)};window.__tree=${JSON.stringify(tree)};window.__calls=[];
      api=async(url,opts={})=>{const c=x=>JSON.parse(JSON.stringify(x));__calls.push([url,opts.method||'GET',opts.body?c(opts.body):null]);
        if(url==='/api/videos/library')return c(__lib);
        if(url==='/api/videos/progress')return {success:true};
        if(url==='/api/admin/videos/settings')return opts.method==='PUT'?{success:true,settings:c(opts.body)}:{success:true,settings:c(__set)};
        if(url.startsWith('/api/admin/videos/catalog?status='))return {success:true,items:c(__pub)};
        if(url.startsWith('/api/admin/videos/folders/tree'))return {success:true,tree:c(__tree)};
        if(url==='/api/admin/videos/cache/status')return {success:true,result:(opts.body.item_ids||[]).includes(11)?{is_ready:true,ready_count:1,candidate_count:1}:{is_ready:false,candidate_count:1,pending_count:1}};
        if(url==='/api/admin/videos/catalog/delete'){__pub=__pub.filter(p=>!opts.body.item_ids.includes(p.id));return {success:true};}
        if(/^\\/api\\/admin\\/videos\\/catalog\\/\\d+$/.test(url)){const id=+url.split('/').pop();__pub=__pub.map(p=>p.id===id?{...p,...opts.body}:p);return {success:true};}
        return {success:true};};
      toast=(m)=>{window.__toast=m;};
      window.fetch=async(url,o={})=>{const data=await api(url,{method:o.method,body:o.body?JSON.parse(o.body):undefined});return {status:200,ok:true,headers:{get:()=>'application/json'},json:async()=>data,text:async()=>JSON.stringify(data)};};
    ` });
    await page.addScriptTag({ path: 'public/js/videos.js' });
    await page.addScriptTag({ path: 'public/js/videos-ui.js' });

    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, ' ').trim());
    const texts = (sel) => page.$$eval(sel, (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
    const click = async (sel) => { await page.click(sel); await tick(); };
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const shot = async (name) => { if (shotDir) await page.screenshot({ path: path.join(shotDir, name), fullPage: true }); };

    await page.evaluate(() => loadVideosPage());
    await page.waitForSelector('.vlx-hero');

    // Top bar + hero.
    assert.ok((await text('.vlx-brand')).endsWith('VideoLib'));
    assert.ok(await page.$('#videoLibrarySearchInput'));
    assert.ok(await page.$('.vlx-gbtn'), 'admin sees Library settings');
    assert.ok((await text('.vlx-tag')).includes('CONTINUE WATCHING'));
    assert.equal(await text('.vlx-hero h1'), 'Lost', 'latest resume (Lost S2E1, 5 min ago) leads the hero');
    assert.ok((await text('.vlx-resume')).includes('Stopped at 20:00'));
    assert.ok((await text('.vlx-resume')).includes('23m left'));
    assert.deepEqual(await texts('.vlx-hero-acts button'), ['▶ Resume', '↺ From start', '⤮ Shuffle']);
    assert.ok(await page.$('.vlx-hero-poster'));
    // Chips + rows.
    assert.deepEqual(await texts('.vlx-fchip'), ['All 4', 'Movies 3', 'Series 1']);
    assert.ok((await text('.vlx-stats')).includes('9 files · Videos'));
    assert.deepEqual(await texts('.vlx-row-h h2'), ['Continue watching', 'Movies', 'Series']);
    assert.deepEqual(await texts('.vlx-wide-t'), ['Lost', 'Inception'], 'one card per series, newest first');
    assert.ok((await text('.vlx-wide-s')).includes('S2 · E1'));
    assert.equal(await page.$$eval('.vlx-grid .vlx-pc', (els) => els.length), 4);
    assert.deepEqual(await page.$$eval('[data-row="movies"] .vlx-pc-t', (els) => els.map((e) => e.textContent)), ['Inception', 'Arrival', 'Heat']);
    assert.ok(await page.$('.vlx-pc .vlx-noposter'), 'Arrival has no poster: themed fallback');
    assert.ok((await texts('.vlx-q')).includes('4K'));
    assert.ok((await texts('.vlx-pc-s')).some((s) => s.includes('2 seasons · 6 eps')));
    const heroBox = await page.$eval('.vlx-hero-poster', (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    assert.deepEqual(heroBox, [200, 290]);
    await noOverflow(1366, 'desktop');
    await shot('vlx-desktop.png');

    // Filter + search.
    await click('.vlx-fchip:nth-child(3)');
    assert.deepEqual(await texts('.vlx-row-h h2'), ['Continue watching', 'Series']);
    await click('.vlx-fchip:nth-child(1)');
    await page.type('#videoLibrarySearchInput', 'heat');
    await tick();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'videoLibrarySearchInput', 'search keeps focus');
    assert.equal(await page.$('.vlx-hero'), null, 'hero hidden while searching');
    assert.deepEqual(await page.$$eval('.vlx-pc-t', (els) => els.map((e) => e.textContent)), ['Heat']);
    assert.ok((await text('[data-row="series"] .vlx-empty')).includes('No series yet'), 'dashed empty box');
    await page.evaluate(() => setVideoLibrarySearch('zzz'));
    await tick();
    assert.ok((await text('.vlx-empty.big')).includes('No matches'));
    await click('.vlx-empty.big .vlx-gbtn');
    assert.ok(await page.$('.vlx-hero'));

    // Player modal.
    await page.evaluate(() => openVideoLibraryDetail('m1'));
    await page.waitForSelector('#modalContent.vlx-player-modal .video-detail-shell', { timeout: 4000 });
    await tick(300);
    assert.ok(await page.$('#videoSeekBar'));
    assert.ok(await page.$('#videoControlPlay'));
    assert.ok(await page.$('.vlx-editbtn'), 'admin edit button in aside');
    assert.ok(await page.$('.vlx-resumechip'), 'resume chip for a partly-watched movie');
    const cols = await page.$eval('.vlx-player-modal .video-detail-body', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    assert.equal(cols, 2, 'player + 280px aside');
    assert.equal(await page.$eval('.vlx-player-modal .video-detail-side', (el) => Math.round(el.getBoundingClientRect().width)), 280);
    await shot('vlx-player.png');
    await page.evaluate(() => closeVideoLibraryDetail());
    await tick(300);
    assert.equal(await page.$eval('#modalOverlay', (el) => el.style.display), 'none');

    // Hero "From start" resets in-memory progress before opening.
    await click('.vlx-hero-acts button:nth-child(2)');
    await page.waitForSelector('.vlx-player-modal .video-detail-shell', { timeout: 4000 });
    assert.equal(await page.evaluate(() => _videoLibraryData.videos.find((v) => v.id === 'l21').progress.current_seconds), 0);
    assert.ok((await text('.video-detail-title')).includes('Lost'));
    await page.evaluate(() => closeVideoLibraryDetail());
    await tick(300);

    // Settings: Folders tab.
    await click('.vlx-gbtn');
    await page.waitForSelector('.vlx-set .vlx-tabs');
    assert.deepEqual(await texts('.vlx-tabs button'), ['📁 Folders', '✓ Published 2', '🛠 Maintenance']);
    assert.ok((await text('#modalContent .modal-head')).includes('Library settings'));
    assert.equal(await page.$eval('#videoAdminDefaultRoot', (el) => el.value), 'D:\\Videos');
    await page.$eval('#videoAdminBrowsePath', (el) => { el.value = 'D:\\Videos\\Lost'; });
    await click('.vlx-inrow .vlx-btn');
    await page.waitForSelector('.vlx-suggest');
    assert.ok((await text('.vlx-suggest')).includes('2 seasons of “Lost”'));
    assert.equal(await page.$$eval('.vlx-trow', (els) => els.length), 4);
    assert.deepEqual(await texts('.vlx-cnt'), ['0 files', '3 files', '3 files', '0 files']);
    assert.equal(await page.$$eval('.vlx-cnt.zero', (els) => els.length), 2);
    assert.ok((await text('.vlx-node .vlx-node:last-child .vlx-tacts')).includes('Empty'));
    await shot('vlx-settings-folders.png');
    await click('.vlx-suggest .vlx-btn');
    assert.equal(await page.$('.vlx-suggest'), null);
    assert.deepEqual(await texts('.vlx-season'), ['✓ Season 1', '✓ Season 2', '○ Extras'], 'extras skipped by default');
    assert.equal(await page.$$eval('.vlx-trow', (els) => els.length), 1, 'series mode folds season folders into the editor');
    await page.$eval('#videoAdminFolderTitle', (el) => { el.value = 'LOST (2004)'; });
    await click('.vlx-season:nth-child(2)');
    assert.equal(await page.$eval('#videoAdminFolderTitle', (el) => el.value), 'LOST (2004)', 'typed title survives a re-render');
    assert.ok((await text('.vlx-season:nth-child(2)')).startsWith('○'));
    // Save settings keeps the other root paths.
    await page.$eval('#videoAdminLibraryTitle', (el) => { el.value = 'Home Cinema'; });
    await click('.vlx-foot .vlx-btn:not(.p)');
    const put = await page.evaluate(() => __calls.filter((c) => c[0] === '/api/admin/videos/settings' && c[1] === 'PUT').pop()[2]);
    assert.equal(put.library_title, 'Home Cinema');
    assert.equal(put.movies_root_path, 'D:\\Videos\\Movies', 'existing settings are not wiped');

    // Published tab.
    await click('.vlx-tabs button:nth-child(2)');
    await page.waitForSelector('.vlx-pi');
    await tick(300);
    assert.deepEqual(await page.$$eval('.vlx-pit', (els) => els.map((e) => e.firstChild.textContent)), ['Heat', 'Inception']);
    assert.ok((await text('.vlx-psum')).includes('2 movies · 0 series'));
    assert.ok((await text('.vlx-psum')).includes('1/2 ready'));
    assert.ok((await texts('.vlx-st.ok')).some((x) => x.startsWith('READY')), 'ready chip for a prepared title');
    assert.ok(await page.$('.vlx-psum .vlx-btn'), 'Prepare all');
    await click('.vlx-pi:nth-child(2) .vlx-piacts .vlx-btn:nth-child(2)');
    assert.equal(await page.$eval('#vlxEditTitle', (el) => el.value), 'Inception');
    assert.equal(await page.$eval('#vlxEditYear', (el) => el.value), '2010');
    await page.$eval('#vlxEditDesc', (el) => { el.value = 'Dream heist.'; });
    await page.$eval('#vlxEditYear', (el) => { el.value = '2011'; });
    await shot('vlx-settings-published.png');
    await click('.vlx-pedit .vlx-btn.p');
    await tick(200);
    const upd = await page.evaluate(() => __calls.filter((c) => c[0] === '/api/admin/videos/catalog/11').pop()[2]);
    assert.equal(upd.synopsis, 'Dream heist.');
    assert.equal(upd.release_year, 2011);
    assert.deepEqual(upd.genres, ['Sci-Fi'], 'other fields are sent back unchanged');
    assert.equal(await page.$('#vlxEditTitle'), null, 'editor closes after save');
    // Remove with the confirm dialog: cancel first, then confirm.
    await click('.vlx-pi:nth-child(1) .vlx-btn.d');
    await page.waitForSelector('.confirm-overlay');
    assert.ok((await text('.confirm-box')).includes('Unpublish title?'));
    await click('.confirm-btn-no');
    await tick(300);
    assert.equal(await page.$$eval('.vlx-pi', (els) => els.length), 2);
    await click('.vlx-pi:nth-child(1) .vlx-btn.d');
    await page.waitForSelector('.confirm-overlay');
    await click('.confirm-btn-yes');
    await tick(400);
    assert.equal(await page.$$eval('.vlx-pi', (els) => els.length), 1);
    assert.ok(String(await page.evaluate(() => window.__toast)).includes('removed'));

    // Maintenance tab.
    await click('.vlx-tabs button:nth-child(3)');
    assert.deepEqual(await page.$$eval('.vlx-mrow b', (els) => els.map((e) => e.textContent)), ['Refresh library', 'Clean cache', 'Clear all published']);
    assert.ok(await page.$('.vlx-mrow.danger .vlx-btn.dd'));
    await shot('vlx-settings-maint.png');
    await click('.vlx-foot .vlx-btn.p');
    assert.equal(await page.$eval('#modalOverlay', (el) => el.style.display), 'none');
    // A background prepare poll must not re-open a closed modal.
    await page.evaluate(() => renderVideoAdminPanel());
    assert.equal(await page.$eval('#modalOverlay', (el) => el.style.display), 'none', 'closed settings stay closed');

    // Empty states.
    await page.evaluate(() => { __lib = { configured: false, root_exists: true, videos: [], message: '' }; return loadVideosPage(); });
    await tick();
    assert.ok((await text('.vlx-empty.big')).includes('Library not set up yet'));
    assert.ok(await page.$('.vlx-empty.big .vlx-gbtn'));
    await page.evaluate(() => { __lib = JSON.parse(JSON.stringify(window.__libBackup || {})); });
    await page.evaluate((l) => { __lib = l; return loadVideosPage(); }, library);
    await tick();

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.evaluate(() => renderVideosPage());
    await tick();
    assert.equal(await page.$eval('.vlx-hero-poster', (el) => getComputedStyle(el).display), 'none');
    await noOverflow(390, 'phone');
    const perRow = await page.$$eval('[data-row="movies"] .vlx-pc', (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    assert.equal(perRow, 1, 'three movie posters fit on one phone row');
    await shot('vlx-phone.png');
    await page.evaluate(() => openVideoLibraryDetail('m3'));
    await page.waitForSelector('.vlx-player-modal .video-detail-shell', { timeout: 4000 });
    await tick(300);
    assert.equal(await page.$eval('.vlx-player-modal .video-detail-body', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), 1);
    await shot('vlx-phone-player.png');
    await page.evaluate(() => closeVideoLibraryDetail());
    await tick(300);
    await click('.vlx-gbtn');
    await page.waitForSelector('.vlx-set .vlx-tabs');
    await noOverflow(390, 'phone settings');
    await shot('vlx-phone-settings.png');

    const relevant = errors.filter((e) => !/videojs|video\.js|Failed to fetch|NotSupportedError|play\(\)/i.test(e));
    assert.deepEqual(relevant, [], 'no page errors');
    console.log('videos design test passed');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
