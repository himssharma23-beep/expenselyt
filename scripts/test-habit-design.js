// Renders the Habit Tracker with sample data in a headless browser and checks the cards, the detail calendar,
// streaks and the pop-ups. Usage: node scripts/test-habit-design.js [screenshotDir]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
const ui = require('../public/js/habit-ui.js');

const habits = [
  { id: 1, name: 'Drink water', default_value: 0, notes: '8 glasses', is_active: true, created_at: '2026-01-01T00:00:00Z', month_one_days: 15, month_total_days: 31, month_percent: 48.39, today_value: 0 },
  { id: 2, name: 'Workout', default_value: 1, notes: '', is_active: true, created_at: '2026-12-01T00:00:00Z', month_one_days: 30, month_total_days: 31, month_percent: 96.77, today_value: 1 },
  { id: 3, name: 'Reading', default_value: 0, notes: '', is_active: false, created_at: '2026-01-01T00:00:00Z', month_one_days: 0, month_total_days: 31, month_percent: 0, today_value: 0 },
];
const yearSummary = { one_days: 180, total_days: 365, percent: 49.32, months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, one_days: 15, total_days: 30, percent: i === 11 ? 48.39 : 50 })) };
const years = [{ year: 2025, one_days: 100, total_days: 365, percent: 27.4 }, { year: 2026, one_days: 180, total_days: 365, percent: 49.32 }];

// Pure helpers first.
{
  assert.equal(ui.monthKey(2026, 3), '2026-03');
  assert.equal(ui.addMonthKey('2026-12', 1), '2027-01');
  assert.equal(ui.addMonthKey('2026-01', -1), '2025-12');
  assert.equal(ui.monthLabel('2026-12'), 'December 2026');
  assert.equal(ui.monthLabel('2026-12', false), 'Dec 2026');
  assert.equal(ui.daysIn('2028-02'), 29);
  assert.equal(ui.pctText(15, 31), '48.39%');
  assert.equal(ui.pctText(0, 0), '—');
  assert.equal(ui.habitColor({ id: 7 }), ui.habitColor({ id: 1 }));
  assert.equal(ui.initials('Drink water'), 'DW');
  assert.equal(ui.initials('Yoga'), 'YO');
  const entries = [{ entry_date: '2026-12-02', entry_value: 1, is_auto: false }, { entry_date: '2026-12-03T00:00:00Z', entry_value: 0, is_auto: true }];
  const days = ui.monthDays('2026-12', entries, 1, '2026-12-04');
  assert.equal(days.length, 31);
  assert.deepEqual(days.slice(0, 5).map(d => [d.value, d.auto, d.future, d.isToday]), [[1, true, false, false], [1, false, false, false], [0, true, false, false], [1, true, false, true], [1, true, true, false]]);
  assert.deepEqual(ui.monthCount(days), { done: 3, total: 31, past: 4, edited: 1 });
  assert.equal(ui.bestRun(days), 2);
  const set = new Set(['2026-12-01', '2026-12-02', '2026-12-03']);
  const at = d => (d < '2026-11-30' ? null : set.has(d) ? 1 : 0);
  assert.deepEqual(ui.currentStreak(at, '2026-12-03'), { days: 3, open: false });
  assert.deepEqual(ui.currentStreak(at, '2026-12-04'), { days: 3, open: false }, 'today not marked: counts up to yesterday');
  assert.deepEqual(ui.currentStreak(at, '2026-12-05'), { days: 0, open: false });
  assert.deepEqual(ui.currentStreak(d => (d >= '2026-12-01' ? 1 : null), '2026-12-03'), { days: 3, open: true });
  assert.equal(ui.calendarCells('2026-12', days).filter(c => c.blank).length, 1, 'Dec 2026 starts on a Tuesday');
  assert.equal(ui.calendarCells('2026-06', ui.monthDays('2026-06', [], 0, '2026-06-01')).filter(c => c.blank).length, 0, 'Jun 2026 starts on a Monday');
  assert.deepEqual(ui.heroToday(habits), { active: 2, done: 1, count: 3 });
}

(async () => {
  const shotDir = process.argv[2] || '';
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
    await page.setContent('<main id="main"></main><div id="modalOverlay" style="display:none"><div id="modalContent" class="modal"></div></div>');
    for (const css of ['app.css', 'emi-tracker.css', 'planner.css', 'school-kids.css', 'tracker.css', 'habit.css']) await page.addStyleTag({ path: 'public/css/' + css });
    await page.addScriptTag({ path: 'public/js/utils.js' });
    await page.addScriptTag({ path: 'public/js/habit-ui.js' });
    await page.addScriptTag({ content: `
      window.__h=${JSON.stringify(habits)};window.__ys=${JSON.stringify(yearSummary)};window.__yrs=${JSON.stringify(years)};window.__calls=[];
      window.__marks={}; // posted days: 'id:date' → value
      // Drink water: done 1–5 and 20–29 Dec. Workout: default 1, missed 15 Dec. Reading: nothing.
      const base=(id,date)=>{
        if(id===1){const d=Number(date.slice(8));return date.slice(0,7)==='2026-12'&&(d<=5||(d>=20&&d<=29))?[1,false]:[0,true];}
        if(id===2)return date==='2026-12-15'?[0,false]:[1,true];
        return [0,true];};
      const monthEntries=(id,y,m)=>{const n=new Date(y,m,0).getDate();const out=[];
        for(let d=1;d<=n;d++){const date=y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');let [v,auto]=base(id,date);
          const k=id+':'+date;if(k in __marks){v=__marks[k];auto=false;}out.push({entry_date:date,entry_value:v,is_auto:auto});}
        return out;};
      downloadHabitTrackersOverviewPdf=(...a)=>{window.__pdf=a;};downloadHabitTrackerDetailPdf=(...a)=>{window.__pdf=a;};
      api=async(url,options)=>{__calls.push([url,options]);const c=x=>JSON.parse(JSON.stringify(x));
        if(/^\\/api\\/habit-trackers\\?year=\\d+&month=\\d+$/.test(url))return {trackers:c(__h)};
        let m=url.match(/^\\/api\\/habit-trackers\\/(\\d+)\\/entries\\?year=(\\d+)&month=(\\d+)$/);
        if(m)return {entries:monthEntries(Number(m[1]),Number(m[2]),Number(m[3]))};
        m=url.match(/^\\/api\\/habit-trackers\\/(\\d+)\\/entries$/);
        if(m&&options&&options.method==='POST'){__marks[m[1]+':'+options.body.date]=options.body.entry_value;return {success:true};}
        if(/year-summary/.test(url))return {summary:c(__ys)};
        if(/\\/years$/.test(url))return {years:c(__yrs)};
        if(url==='/api/habit-trackers'&&options&&options.method==='POST')return {id:9};
        return {success:true};};
      toast=(m)=>{window.__toast=m;};
      todayStr=()=> '2026-12-30';
    ` });
    const app = fs.readFileSync('public/js/app.js', 'utf8');
    assert.ok(!/function (loadHabitTracker|renderHabitTrackerGrid|renderHabitTrackerDetail|showHabitTrackerModal|openHabitTrackerDetail|toggleHabitEntry)\(/.test(app), 'app.js no longer defines the habit page');
    assert.ok(!/_habitTrackers|_selectedHabitTrackerId/.test(app), 'old habit state is gone from app.js');
    assert.ok(/_MONTHS_LONG/.test(app), 'shared month names stay in app.js');
    await page.evaluate(() => loadHabitTracker());
    await page.waitForSelector('.hbt-hero');

    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim());
    const texts = sel => page.$$eval(sel, els => els.map(el => el.textContent.replace(/\s+/g, ' ').trim()));
    const posts = () => page.evaluate(() => __calls.filter(c => /^\/api\/habit-trackers\/\d+\/entries$/.test(c[0]) && c[1]?.method === 'POST').map(c => [c[0], c[1].body]));
    const lastCall = (url, method) => page.evaluate((u, m) => [...__calls].reverse().find(c => c[0] === u && (!m || (c[1] && c[1].method === m))), url, method);
    const tick = (ms = 120) => new Promise(r => setTimeout(r, ms));
    const pop = () => page.$eval('#modalContent', el => { const r = el.getBoundingClientRect(); return { cls: el.className, w: r.width, h: r.height }; });
    const noOverflow = async (w, label) => { const x = await page.evaluate(() => document.documentElement.scrollWidth); assert.ok(x <= w, `no horizontal overflow (${label}): ${x}`); };
    const card = n => `.hbt-card:not(.hbt-add):nth-child(${n})`;

    // Hero + cards.
    assert.equal(await text('.hbt-htitle small'), 'HABITS · TODAY');
    assert.equal(await text('.hbt-htitle h1'), '1 / 2 done');
    assert.equal(await text('.hbt-htitle span'), '2 active habits · tap a card’s button when you finish');
    assert.equal(await text('.hbt-hnav b'), 'December 2026');
    assert.equal(await page.$eval('.hbt-hnav [data-act="next-month"]', el => el.disabled), true, 'cannot go past the current month');
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-name b'), ['Drink water', 'Workout', 'Reading']);
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-name small'), ['8 glasses', 'Active', 'Paused']);
    assert.ok(await page.$(card(3) + '.is-off'));
    await page.waitForFunction(() => document.querySelector('.hbt-card-foot')?.textContent.includes('Streak 10d'));
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-today'), ['Mark today', 'Done today', 'Mark today']);
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-ring'), ['48%', '94%', '0%']);
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-card-foot > span:first-child'), ['15 of 31 days', '29 of 31 days', '0 of 31 days']);
    assert.deepEqual(await texts('.hbt-card:not(.hbt-add) .hbt-card-foot > span:nth-child(2)'), ['Streak 10d · best 10d', 'Streak 15d · best 15d', 'Streak 0d · best 0d']);
    assert.equal(await page.$$eval(card(1) + ' .hbt-dot', n => n.length), 31);
    assert.equal(await page.$eval(card(1) + ' .hbt-dot[data-date="2026-12-30"]', el => el.className), 'hbt-dot is-off is-today');
    assert.equal(await page.$eval(card(1) + ' .hbt-dot[data-date="2026-12-31"]', el => el.className + '|' + el.disabled), 'hbt-dot is-future|true');
    assert.equal(await page.$eval(card(1) + ' .hbt-dot[data-date="2026-12-20"]', el => el.className), 'hbt-dot is-on');
    assert.equal(await page.$eval(card(1) + ' .hbt-edit', el => getComputedStyle(el).opacity), '0', 'edit shows on hover');
    assert.equal(await text('.hbt-add small'), 'Workout, reading, 8 glasses of water…');
    const box = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { c1: r('.hbt-card:nth-child(1)'), c2: r('.hbt-card:nth-child(2)'), c3: r('.hbt-card:nth-child(3)'), hero: r('.hbt-hero') };
    });
    assert.equal(Math.round(box.c1.top), Math.round(box.c2.top));
    assert.equal(Math.round(box.c1.top), Math.round(box.c3.top), 'three cards per row on a laptop');
    assert.ok(box.hero.height < 110, 'compact hero: ' + box.hero.height);
    assert.ok(box.c1.height < 140, 'compact habit card: ' + box.c1.height);
    await noOverflow(1280, 'laptop list');
    await page.click('[data-act="pdf-overview"]');
    assert.deepEqual(await page.evaluate(() => window.__pdf), [2026, 12]);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-laptop-list.png'), fullPage: true });

    // Mark today from the card: optimistic, then streak grows.
    await page.click(card(1) + ' [data-act="today"]');
    assert.equal(await text(card(1) + ' .hbt-today'), 'Done today');
    assert.equal(await text('.hbt-htitle h1'), '2 / 2 done');
    await tick(200);
    assert.deepEqual((await posts()).pop(), ['/api/habit-trackers/1/entries', { date: '2026-12-30', entry_value: 1, is_auto: false }]);
    assert.equal(await text(card(1) + ' .hbt-card-foot > span:nth-child(2)'), 'Streak 11d · best 11d');
    assert.equal(await page.evaluate(() => window.__toast), 'Drink water · done today ✓');
    // A dot toggles that day.
    await page.click(card(1) + ' .hbt-dot[data-date="2026-12-06"]');
    await tick(200);
    assert.deepEqual((await posts()).pop()[1], { date: '2026-12-06', entry_value: 1, is_auto: false });
    assert.equal(await text(card(1) + ' .hbt-card-foot > span:first-child'), '17 of 31 days');

    // Detail.
    await page.click(card(1) + ' .hbt-open');
    await page.waitForSelector('.hbt-cal .hbt-day:not(.is-blank)');
    await page.waitForFunction(() => document.querySelectorAll('.hbt-ychip').length === 2);
    assert.equal(await text('.hbt-dtitle h1'), 'Drink water');
    assert.equal(await text('.hbt-dtitle .emt-hero-title span'), 'Days start as 0 · 8 glasses');
    assert.deepEqual(await texts('.hbt-ychip b:first-child'), ['2026', '2025']);
    assert.ok(await page.$('.hbt-ychip.is-on[data-year="2026"]'));
    assert.deepEqual(await texts('.hbt-kpi small'), ['THIS MONTH', 'YEAR 2026', 'CURRENT STREAK', 'BEST STREAK']);
    assert.deepEqual(await texts('.hbt-kpi > b'), ['17 / 31', '180 / 365', '11 days', '11 days']);
    assert.deepEqual(await texts('.hbt-kpi > span'), ['54.84%', '49.32%', 'including today', 'in Dec 2026']);
    assert.equal(await page.$$eval('.hbt-tile', n => n.length), 12);
    assert.ok(await page.$('.hbt-tile.is-on[data-key="2026-12"]'));
    assert.equal(await text('.hbt-tile[data-key="2026-12"] b'), '48%');
    assert.deepEqual(await texts('.hbt-dow'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    assert.equal(await page.$$eval('.hbt-day.is-blank', n => n.length), 1);
    assert.equal(await page.$$eval('.hbt-day:not(.is-blank)', n => n.length), 31);
    assert.equal(await page.$eval('.hbt-day[data-date="2026-12-19"]', el => el.className), 'hbt-day is-off');
    assert.equal(await page.$eval('.hbt-day[data-date="2026-12-30"]', el => el.className), 'hbt-day is-on is-today');
    assert.equal(await page.$eval('.hbt-day[data-date="2026-12-31"]', el => el.className + '|' + el.disabled), 'hbt-day is-future|true');
    assert.equal(await text('.hbt-calhint'), 'Tap a day to switch between done (1) and not done (0).');
    assert.match(await text('.hbt-msum'), /^17 of 31 days · 54.84% · 17 days changed$/);
    const cal = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { d1: r('.hbt-day[data-date="2026-12-01"]'), d2: r('.hbt-day[data-date="2026-12-02"]'), card: r('.hbt-calcard'), hero: r('.hbt-dhero') }; });
    assert.equal(Math.round(cal.d1.top), Math.round(cal.d2.top));
    assert.ok(cal.card.height < 400, 'compact calendar: ' + cal.card.height);
    assert.ok(cal.hero.height < 220, 'compact detail hero: ' + cal.hero.height);
    await noOverflow(1280, 'laptop detail');
    await page.click('[data-act="pdf-month"]');
    assert.deepEqual(await page.evaluate(() => window.__pdf), [1, 'Drink water', 2026, 12]);
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-laptop-detail.png'), fullPage: true });

    // Tap a day: 19 Dec joins the run → streak goes back further.
    await page.click('.hbt-day[data-date="2026-12-19"]');
    await tick(200);
    assert.deepEqual((await posts()).pop()[1], { date: '2026-12-19', entry_value: 1, is_auto: false });
    assert.equal(await page.$eval('.hbt-day[data-date="2026-12-19"]', el => el.className), 'hbt-day is-on');
    assert.equal(await text('.hbt-kpi:nth-child(3) b'), '12 days');

    // Mark all done: only past, not-done days.
    let before = (await posts()).length;
    await page.click('[data-act="all-done"]');
    await tick(400);
    const marked = (await posts()).slice(before).map(p => p[1].date);
    assert.equal(marked.length, 12);
    assert.ok(!marked.includes('2026-12-31') && !marked.includes('2026-12-20'));
    assert.deepEqual(await texts('.hbt-kpi > b').then(x => x.slice(0, 1)), ['30 / 31']);
    assert.equal(await page.$eval('[data-act="all-done"]', el => el.disabled), true);
    assert.equal(await page.evaluate(() => window.__toast), '12 days marked done');

    // Clear: asks first.
    await page.click('[data-act="clear"]');
    await page.waitForSelector('.skd-confirm');
    assert.match((await pop()).cls, /pln-modal skd-modal trk-modal hbt-modal/);
    assert.match(await text('.skd-confirm'), /Set 30 done days in December 2026 back to not done \(0\)\?/);
    assert.equal(await text('#hbtMain'), 'Clear days');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-pop-clear.png') });
    before = (await posts()).length;
    await page.click('#hbtMain');
    await tick(500);
    assert.equal((await posts()).slice(before).length, 30);
    assert.ok((await posts()).slice(before).every(p => p[1].entry_value === 0));
    assert.equal(await text('.hbt-kpi:nth-child(3) b'), '0 days');
    assert.equal(await text('.hbt-kpi:nth-child(3) span'), 'up to yesterday');

    // Month navigation: tile + prev.
    await page.click('.hbt-tile[data-key="2026-11"]');
    await page.waitForFunction(() => document.querySelector('.hbt-calnav b')?.textContent === 'November 2026');
    assert.equal(await page.$eval('.hbt-calnav [data-act="next-month"]', el => el.disabled), false);
    assert.ok(await lastCall('/api/habit-trackers/1/entries?year=2026&month=11'));
    await page.click('.hbt-ychip[data-year="2025"]');
    await page.waitForFunction(() => document.querySelector('.hbt-calnav b')?.textContent === 'December 2025');
    assert.ok(await lastCall('/api/habit-trackers/1/year-summary?year=2025'));
    await page.click('.hbt-ychip[data-year="2026"]');
    await page.waitForFunction(() => document.querySelector('.hbt-calnav b')?.textContent === 'December 2026');

    // Import pop-up.
    await page.click('[data-act="import"]');
    await page.waitForSelector('#hbtImpDrop');
    assert.equal(await page.$eval('#hbtImpYear', el => el.value), '2026');
    assert.equal(await text('#hbtMain'), 'Preview');
    await page.click('#hbtMain');
    assert.equal(await text('#hbtErr'), 'Choose a file first.');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-pop-import.png') });
    await page.evaluate(() => closeModal());

    // Edit pop-up from the detail hero.
    await page.click('.hbt-dhero [data-act="edit"]');
    await page.waitForSelector('#hbtName');
    assert.equal(await page.$eval('#hbtName', el => el.value), 'Drink water');
    assert.equal(await page.$$eval('.hbt-presets', n => n.length), 0, 'no presets when editing');
    assert.ok(await page.$('#hbtDef [data-def="0"].is-on'));
    assert.equal(await page.$eval('#hbtActive', el => el.checked), true);
    assert.equal(await text('.skd-mh-ic'), 'DW');
    await page.click('#hbtDef [data-def="1"]');
    await page.click('.hbt-sw .trk-sw');
    await page.click('#hbtMain');
    await tick(250);
    assert.deepEqual((await lastCall('/api/habit-trackers/1', 'PUT'))[1].body, { name: 'Drink water', default_value: 1, notes: '8 glasses', is_active: false });
    assert.equal(await page.evaluate(() => window.__toast), 'Saved · Drink water');
    assert.ok(await page.$('.hbt-dhero'), 'stays on the detail after saving');

    // Delete confirm.
    await page.click('.hbt-dhero [data-act="edit"]');
    await page.waitForSelector('#hbtDel');
    await page.click('#hbtDel');
    await page.waitForSelector('.skd-confirm');
    assert.match(await text('.skd-confirm'), /Delete Drink water and all its marked days\?\s*To keep the history, pause it instead\./);
    await page.evaluate(() => closeModal());

    // Add pop-up: presets.
    await page.click('[data-act="back"]');
    await page.waitForSelector('.hbt-hero');
    await page.click('.hbt-hero [data-act="add"]');
    await page.waitForSelector('.hbt-presets');
    assert.deepEqual(await texts('.hbt-presets .pln-qchip'), ['Drink water', 'Workout', 'Reading', 'Walk 10k steps', 'No sugar', 'Meditate']);
    assert.deepEqual(await texts('#hbtDef .trk-opt b'), ['Not done (0)', 'Done (1)']);
    await page.click('#hbtMain');
    assert.equal(await text('#hbtErr'), 'Name the habit');
    await page.click('.hbt-presets [data-preset="Meditate"]');
    assert.equal(await page.$eval('#hbtName', el => el.value), 'Meditate');
    const hp = await pop();
    assert.ok(hp.w <= 460 && hp.h < 600, 'compact habit pop-up: ' + JSON.stringify(hp));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-pop-habit.png') });
    await page.click('#hbtMain');
    await tick(250);
    assert.deepEqual((await lastCall('/api/habit-trackers', 'POST'))[1].body, { name: 'Meditate', default_value: 0, notes: '', is_active: true });
    assert.equal(await page.$eval('#modalOverlay', el => el.style.display), 'none');

    // Phone.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await tick(400);
    await noOverflow(390, 'phone list');
    const pl = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { hero: r('.hbt-hero').height, c1: r('.hbt-card:nth-child(1)'), c2: r('.hbt-card:nth-child(2)'), edit: getComputedStyle(document.querySelector('.hbt-edit')).opacity, nav: r('.hbt-hnav'), add: r('.hbt-hero [data-act="add"]') };
    });
    assert.ok(pl.hero < 160, 'compact phone hero: ' + pl.hero);
    assert.ok(pl.c1.height < 130, 'compact phone card: ' + pl.c1.height);
    assert.ok(pl.c2.top > pl.c1.top + 10, 'one card per row on phone');
    assert.equal(pl.edit, '1', 'edit button always visible on touch screens');
    assert.ok(Math.abs((pl.nav.top + pl.nav.height / 2) - (pl.add.top + pl.add.height / 2)) < 4, 'month nav and buttons share a row');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-phone-list.png'), fullPage: true });
    await page.click(card(2) + ' .hbt-open');
    await page.waitForSelector('.hbt-cal .hbt-day:not(.is-blank)');
    await page.waitForFunction(() => document.querySelectorAll('.hbt-ychip').length === 2);
    await noOverflow(390, 'phone detail');
    const pc = await page.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect().toJSON();
      return { mon: r('.hbt-dow:nth-child(1)'), sun: r('.hbt-dow:nth-child(7)'), cal: r('.hbt-cal'), day: r('.hbt-day[data-date="2026-12-01"]'), k1: r('.hbt-kpi:nth-child(1)'), k2: r('.hbt-kpi:nth-child(2)'), k3: r('.hbt-kpi:nth-child(3)'), t1: r('.hbt-tile:nth-child(1)'), t7: r('.hbt-tile:nth-child(7)'), t6: r('.hbt-tile:nth-child(6)') };
    });
    assert.equal(Math.round(pc.mon.top), Math.round(pc.sun.top), 'seven columns fit the phone');
    assert.ok(pc.cal.right <= 390, 'calendar fits: ' + pc.cal.right);
    assert.ok(pc.day.height <= 44, 'compact phone day: ' + pc.day.height);
    assert.equal(Math.round(pc.k1.top), Math.round(pc.k2.top));
    assert.ok(pc.k3.top > pc.k1.top + 10, 'KPIs 2×2 on phone');
    assert.equal(Math.round(pc.t6.top), Math.round(pc.t1.top));
    assert.ok(pc.t7.top > pc.t1.top + 10, 'month tiles: 6 per row on phone');
    assert.ok(pc.t1.height < 64, 'short phone month tiles: ' + pc.t1.height);
    assert.ok(await page.$eval('.hbt-dhero [data-act="import"]', el => el.getBoundingClientRect().height) <= 34, 'Import Excel stays on one line');
    assert.equal(await text('.hbt-dtitle .emt-hero-title span'), 'Days start as 1');
    assert.equal(await page.$eval('.hbt-day[data-date="2026-12-15"]', el => el.className), 'hbt-day is-off');
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-phone-detail.png'), fullPage: true });
    await page.click('.hbt-dhero [data-act="edit"]');
    await page.waitForSelector('#hbtName');
    const pp = await pop();
    assert.ok(pp.w <= 390, 'habit pop-up fits the phone: ' + JSON.stringify(pp));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, 'hbt-pop-phone.png') });
    await page.evaluate(() => closeModal());

    assert.deepEqual(errors, []);
    console.log('habit design checks passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
