const { buildSocietyCustomMobilePdf } = require('./society-mobile-pdf');
const { pdfThemeVars, pdfPageCss } = require('./pdf-theme');
const { todayIso } = require('./request-date');
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const SHARED_SOCIETY_MAP_PRESETS = {
  raman_enclave_v1: {
    key: 'raman_enclave_v1',
    label: 'Raman Enclave Layout',
    width: 900,
    height: 780,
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
    floorPlots: { 1: ['SF', 'FF', 'GF'], 41: ['SF', 'FF', 'GF'], 87: ['SF', 'FF', 'GF'] },
  },
};

function sharedSocietyMapPreset(society = {}) {
  const key = String(society?.map_layout_key || '').trim();
  if (key && SHARED_SOCIETY_MAP_PRESETS[key]) return SHARED_SOCIETY_MAP_PRESETS[key];
  const fallbackName = String(society?.name || '').trim().toLowerCase();
  if (!key && fallbackName === 'raman enclave') return SHARED_SOCIETY_MAP_PRESETS.raman_enclave_v1;
  return null;
}

function sharedSocietyFloorPlots(society = {}, preset = null) {
  if (Array.isArray(society?.map_floor_plots)) {
    return [...new Set(society.map_floor_plots.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0))].sort((a, b) => a - b);
  }
  if (typeof society?.map_floor_plots === 'string') {
    return [...new Set(
      society.map_floor_plots
        .split(/[,\s;|]+/)
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0)
    )].sort((a, b) => a - b);
  }
  const source = preset || sharedSocietyMapPreset(society);
  return Object.keys(source?.floorPlots || {}).map(Number).filter((item) => Number.isInteger(item) && item > 0).sort((a, b) => a - b);
}

function sharedMapPlotMeta(plot) {
  if (plot && typeof plot === 'object' && !Array.isArray(plot)) {
    const id = String(plot.id || plot.label || '').trim();
    const label = String(plot.label || plot.id || '').trim() || id || '-';
    const kind = String(plot.kind || 'house').trim().toLowerCase() === 'shop' ? 'shop' : 'house';
    return { id: id || label, label, kind };
  }
  const label = String(plot || '').trim() || '-';
  return { id: label, label, kind: 'house' };
}

function sharedMapNormalizeLabel(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sharedMapFloorAliases(code = '') {
  const normalized = String(code || '').trim().toUpperCase();
  if (normalized === 'GF') return ['gf', 'ground', 'ground floor', 'groundfloor'];
  if (normalized === 'FF') return ['ff', 'first', 'first floor', 'firstfloor'];
  if (normalized === 'SF') return ['sf', 'second', 'second floor', 'secondfloor', 'terrace'];
  return [];
}

function sharedMapShopAliases(meta = {}) {
  const label = sharedMapNormalizeLabel(meta.label || meta.id || '');
  const id = sharedMapNormalizeLabel(meta.id || '');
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

function sharedMapMemberForUnit(members = [], plotNo, floorCode = '', plotKind = 'house', plotLabel = '') {
  const plotNumber = Number(plotNo || 0);
  const meta = { id: plotNo, label: plotLabel || plotNo, kind: plotKind };
  if (plotKind === 'shop') {
    const aliases = sharedMapShopAliases(meta);
    const scored = (members || []).map((member) => {
      const label = sharedMapNormalizeLabel(member?.unit_label || '');
      if (!label) return null;
      const propertyType = String(member?.property_type || '').trim().toLowerCase();
      const hasShopWord = label.includes('shop') || propertyType === 'shop';
      const aliasMatch = aliases.some((alias) => alias && (label === alias || label.includes(alias)));
      if (!hasShopWord && !aliasMatch) return null;
      let score = 10;
      if (propertyType === 'shop') score += 14;
      if (aliasMatch) score += 20;
      if (label === aliases[0]) score += 8;
      if (member?.is_active !== false) score += 4;
      return { member, score };
    }).filter(Boolean);
    scored.sort((a, b) => b.score - a.score || String(a.member?.unit_label || '').localeCompare(String(b.member?.unit_label || '')));
    return scored[0]?.member || null;
  }
  if (!(plotNumber > 0)) return null;
  const normalizedFloor = String(floorCode || '').trim().toUpperCase();
  const aliases = sharedMapFloorAliases(normalizedFloor);
  const hasKnownFloor = (label) => ['gf', 'ground', 'ff', 'first', 'sf', 'second'].some((token) => label.includes(token));
  const scored = (members || []).map((member) => {
    const label = sharedMapNormalizeLabel(member?.unit_label || '');
    const numbers = (label.match(/\d+/g) || []).map(Number);
    if (!numbers.includes(plotNumber)) return null;
    let score = 10;
    if (numbers[0] === plotNumber) score += 8;
    if (label === String(plotNumber)) score += 20;
    if (label.startsWith(`${plotNumber} `) || label.endsWith(` ${plotNumber}`)) score += 6;
    if (member?.is_active !== false) score += 4;
    if (normalizedFloor) {
      const floorMatch = aliases.some((alias) => label.includes(alias));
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

function sharedMapMemberValue(member, isAllTime) {
  return Number(isAllTime ? (member?.total_contributed || 0) : (member?.selected_month_amount || 0));
}

function sharedMapUnitStatus(member, isAllTime) {
  if (!member) return 'blank';
  if (member.is_active === false && sharedMapMemberValue(member, isAllTime) <= 0) return 'blank';
  if (isAllTime) return Number(member.total_contributed || 0) > 0 ? 'paid' : 'unpaid';
  if (String(member.selected_month_status || '').toLowerCase() === 'paid') return 'paid';
  return 'unpaid';
}

function sharedBuildMapUnits(society = {}) {
  const preset = sharedSocietyMapPreset(society);
  if (!preset) return [];
  const floorPlots = new Set(sharedSocietyFloorPlots(society, preset));
  const showShops = society?.show_shops_in_map !== false;
  const units = [];
  preset.blocks.forEach((block) => {
    (block.plots || []).forEach((plot, index) => {
      const meta = sharedMapPlotMeta(plot);
      if (!showShops && meta.kind === 'shop') return;
      const col = index % Number(block.cols || 1);
      const row = Math.floor(index / Number(block.cols || 1));
      const baseX = Number(block.x || 0) + col * Number(block.cw || 0);
      const baseY = Number(block.y || 0) + row * Number(block.ch || 0);
      const plotNo = Number(meta.label);
      const plotHasFloors = meta.kind === 'house' && floorPlots.has(plotNo);
      if (plotHasFloors) {
        ['SF', 'FF', 'GF'].forEach((floorCode, floorIndex) => {
          units.push({
            plotNo: meta.label,
            plotLabel: meta.label,
            floorCode,
            kind: meta.kind,
            x: baseX,
            y: baseY + (Number(block.ch || 0) / 3) * floorIndex,
            w: Number(block.cw || 0),
            h: Number(block.ch || 0) / 3,
          });
        });
      } else {
        units.push({
          plotNo: meta.label,
          plotLabel: meta.label,
          floorCode: '',
          kind: meta.kind,
          x: baseX,
          y: baseY,
          w: Number(block.cw || 0),
          h: Number(block.ch || 0),
        });
      }
    });
  });
  return units;
}

function createFormatters(prefs = {}) {
  const currencyCode = String(prefs.currencyCode || prefs.currency_code || 'INR').trim().toUpperCase() || 'INR';
  const localeCode = String(prefs.localeCode || prefs.locale_code || 'en-IN').trim() || 'en-IN';
  const timeZone = String(prefs.timeZone || prefs.time_zone || '').trim() || null;

  function fmtCur(n) {
    const value = Number(n || 0);
    try {
      return new Intl.NumberFormat(localeCode, {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    } catch (_err) {
      return `${currencyCode} ${value.toFixed(2)}`;
    }
  }

  function toLocalIsoDate(value) {
    if (!value && value !== 0) return '';
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return '';
      return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
    }
    const raw = String(value || '').trim();
    if (!raw) return '';
    const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
    if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
    const dmy = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? '' : toLocalIsoDate(parsed);
  }

  function fmtDate(str) {
    if (!str) return '-';
    const raw = String(str).trim();
    if (!raw) return '-';
    const normalized = toLocalIsoDate(raw);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(normalized)
      ? new Date(`${normalized}T00:00:00`)
      : new Date(raw);
    if (Number.isNaN(d.getTime())) return '-';
    const options = { day: 'numeric', month: 'short', year: 'numeric' };
    if (timeZone && normalized !== raw) options.timeZone = timeZone;
    return d.toLocaleDateString(localeCode, options);
  }

  return { fmtCur, fmtDate, currencyCode, localeCode, timeZone };
}

function pdfGeneratedLabel() {
  let day = '';
  try {
    const iso = todayIso();
    day = new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (_err) {
    day = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return `Expense Lite AI · Generated ${day}`;
}

const CARD_TONES = { green: 'good', red: 'bad', amber: 'warn', blue: 'info', good: 'good', bad: 'bad', warn: 'warn', info: 'info' };

function renderSummaryCards(totals) {
  const cards = Array.isArray(totals.cards) ? totals.cards : [
    { label: 'Total', value: totals.total },
    { label: 'Fair', value: totals.fair },
    { label: 'Extra', value: totals.extra },
    { label: 'Entries', value: totals.count },
  ];
  const cols = Math.max(1, Math.min(cards.length, 4));
  return `<div class="kpis" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cards.map((card) => `
    <div class="kpi ${CARD_TONES[String(card.color || card.tone || '').toLowerCase()] || ''}">
      <div class="kpi-label">${escapeHtml(card.label)}</div>
      <div class="kpi-value">${escapeHtml(card.value)}</div>
      ${card.meta ? `<div class="kpi-meta">${escapeHtml(card.meta)}</div>` : ''}
    </div>`).join('')}
  </div>`;
}

// Numbers, amounts and percentages read best right-aligned; decide per column from its body cells.
const NUMERIC_CELL = /^[-+−]?\s*(?:[A-Z]{1,3}\s?\$|[A-Z]{3}|₹|Rs\.?|\$|€|£|¥)?\s*[-+−]?\d[\d,]*(?:\.\d+)?\s*(?:%|[KkLM]|Cr|L)?$/;
function numericColumns(rows, count) {
  const result = [];
  for (let i = 0; i < count; i += 1) {
    let seen = 0, numeric = 0;
    for (const row of rows) {
      const text = String(row?.[i] ?? '').replace(/ /g, ' ').trim();
      if (!text || text === '-' || text === '—') continue;
      seen += 1;
      if (NUMERIC_CELL.test(text)) numeric += 1;
    }
    if (seen && numeric === seen) result.push(i);
  }
  return result;
}

function densityClass(count) {
  if (count >= 10) return 'xdense';
  if (count >= 7) return 'dense';
  return '';
}

const TOTAL_ROW = /^(grand\s+)?totals?\b|^net\b|^all time total\b/i;

function renderRows(rows) {
  return rows.map((row) => `
    <tr>
      <td>${escapeHtml(row.primary)}</td>
      <td class="meta">${escapeHtml(row.secondary)}</td>
      <td class="num">${escapeHtml(row.amount)}</td>
      <td class="meta">${escapeHtml(row.meta)}</td>
    </tr>
  `).join('');
}

function buildReportPdfHtml({ title, subtitle, breadcrumb, totals, rows }) {
  return buildStructuredPdfHtml({ title, subtitle, breadcrumb, totals: totals || null, rows: rows || [] });
}

function renderInfoSections(sections = []) {
  return sections.map((section) => `
    <section class="block">
      <h2>${escapeHtml(section.title || '')}</h2>
      <div class="info-grid">
        ${(section.rows || []).map((row) => `
          <div class="info-item">
            <div class="info-label">${escapeHtml(row.label || '')}</div>
            <div class="info-value">${escapeHtml(row.value || '-')}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `).join('');
}

function renderTables(tables = []) {
  return tables.map((table) => {
    const headerRows = table.headerRows || [(table.columns || []).map((content) => ({ content }))];
    const rows = table.rows || [];
    const count = Math.max(
      ...headerRows.map((hr) => hr.reduce((n, cell) => n + Math.max(1, Number(cell.colSpan) || 1), 0)),
      ...rows.map((row) => (row || []).length),
      1
    );
    const autoNumeric = numericColumns(rows, count);
    const align = (index) => {
      const explicit = table.columnAlignments?.[index];
      if (['left', 'center', 'right'].includes(explicit)) return explicit;
      if (autoNumeric.includes(index)) return 'right';
      if (!table.columnAlignments && table.headerRows && index >= 3) return 'right';
      return '';
    };
    return `
    <section class="block">
      ${table.title ? `<h2>${escapeHtml(table.title)}</h2>` : ''}
      ${table.subtitle ? `<div class="sub">${escapeHtml(table.subtitle)}</div>` : ''}
      <div class="table-card">
        <table class="${densityClass(count)}">
          <thead>
            ${headerRows.map((headers) => `<tr>${headers.map((cell, index) => `<th colspan="${Math.max(1, Number(cell.colSpan) || 1)}" rowspan="${Math.max(1, Number(cell.rowSpan) || 1)}"${headers.length === count && align(index) === 'right' ? ' class="r"' : ''}>${escapeHtml(cell.content || '')}</th>`).join('')}</tr>`).join('')}
          </thead>
          <tbody>
            ${rows.map((row) => {
              const first = String((row || []).find((cell) => String(cell ?? '').trim()) ?? '').trim();
              return `<tr${TOTAL_ROW.test(first) ? ' class="total"' : ''}>${(row || []).map((cell, index) => {
                const a = align(index);
                const classes = [
                  a === 'right' ? 'num' : a === 'center' ? 'c' : '',
                  index === (table.amountColumnIndex ?? -1) ? 'num strong' : '',
                  index === (table.metaColumnIndex ?? -1) ? 'meta' : '',
                  (table.boldColumnIndices || []).includes(index) ? 'strong' : '',
                ].filter(Boolean).join(' ');
                return `<td${classes ? ` class="${classes}"` : ''}>${escapeHtml(cell ?? '')}</td>`;
              }).join('')}</tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
  }).join('');
}

// Shared look of the app's PDFs (structured reports). Colours come from the theme variables.
const PDF_DOC_CSS = `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; color: var(--text); margin: 0; font-size: 10px; line-height: 1.4; background: #fff; }
  .hero { background: linear-gradient(120deg, var(--ink), var(--ink2)); color: var(--on-ink); border: 1px solid var(--ink-line); border-radius: 12px; padding: 14px 16px 13px; margin-bottom: 10px; break-inside: avoid; }
  .brand { font-size: 8px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--brand); display: flex; align-items: center; gap: 6px; }
  .brand i { width: 7px; height: 7px; border-radius: 2px; background: var(--brand); display: inline-block; }
  .hero h1 { font-size: 19px; line-height: 1.15; margin: 6px 0 3px; font-weight: 800; color: var(--on-ink); }
  .hero p { margin: 0; color: var(--on-ink2); font-size: 10.5px; }
  .crumb { display: inline-block; font-size: 9px; color: var(--accent-text); background: var(--soft); border-radius: 999px; padding: 3px 9px; margin: 0 0 10px; font-weight: 600; }
  .kpis { display: grid; gap: 7px; margin: 0 0 12px; }
  .kpi { border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 9px; padding: 8px 10px; background: #fff; break-inside: avoid; }
  .kpi.good { border-left-color: var(--good); } .kpi.bad { border-left-color: var(--bad); } .kpi.warn { border-left-color: var(--warn); } .kpi.info { border-left-color: var(--info); }
  .kpi-label { color: var(--muted); font-size: 7.5px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
  .kpi-value { font-size: 14px; font-weight: 800; color: var(--text); margin-top: 3px; line-height: 1.15; overflow-wrap: anywhere; }
  .kpi.good .kpi-value { color: var(--good); } .kpi.bad .kpi-value { color: var(--bad); } .kpi.warn .kpi-value { color: var(--warn); }
  .kpi-meta { color: var(--muted); font-size: 8px; margin-top: 2px; }
  .block { margin: 0 0 12px; }
  h2 { font-size: 11.5px; margin: 0 0 5px; color: var(--text); font-weight: 800; padding-left: 8px; border-left: 3px solid var(--accent); line-height: 1.2; break-after: avoid; page-break-after: avoid; }
  .sub { color: var(--muted); font-size: 8.5px; margin: -1px 0 6px 11px; }
  .info-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
  .info-item { padding: 7px 10px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); break-inside: avoid; }
  .info-item:nth-child(3n) { border-right: none; }
  .info-label { color: var(--muted); font-size: 7.5px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
  .info-value { font-size: 10.5px; font-weight: 700; color: var(--text); margin-top: 2px; overflow-wrap: anywhere; }
  .table-card { border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
  table { width: 100%; border-collapse: collapse; table-layout: auto; }
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { background: var(--soft); color: var(--accent-text); font-size: 7.8px; font-weight: 800; text-transform: uppercase; letter-spacing: .07em; text-align: left; padding: 6px 8px; border-bottom: 1.5px solid var(--accent); vertical-align: bottom; }
  td { padding: 5.5px 8px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--text); overflow-wrap: anywhere; word-break: break-word; }
  tbody tr:nth-child(even) td { background: var(--soft2); }
  tbody tr:last-child td { border-bottom: none; }
  tr.total td { background: var(--soft) !important; font-weight: 800; color: var(--accent-text); border-top: 1px solid var(--accent); }
  th.r, td.num { text-align: right; }
  td.num { white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.c { text-align: center; }
  td.strong { font-weight: 700; }
  td.meta { color: var(--muted); }
  table.dense th { font-size: 7px; padding: 5px 5px; letter-spacing: .04em; }
  table.dense td { font-size: 8.6px; padding: 4.5px 5px; }
  table.xdense th { font-size: 6.4px; padding: 4px 3px; letter-spacing: .02em; }
  table.xdense td { font-size: 7.6px; padding: 3.5px 3px; }
  table.xdense td.num { white-space: normal; }
`;

function buildStructuredPdfHtml({ title, subtitle, breadcrumb, totals = null, rows = [], sections = [], tables = [] }) {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>${pdfThemeVars()}
      ${pdfPageCss(pdfGeneratedLabel())}
      ${PDF_DOC_CSS}
    </style>
  </head>
  <body>
    <header class="hero">
      <div class="brand"><i></i>Expense Lite AI</div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    </header>
    ${breadcrumb ? `<div class="crumb">${escapeHtml(breadcrumb)}</div>` : ''}
    ${totals ? renderSummaryCards(totals) : ''}
    ${rows?.length ? `
      <section class="block">
        <h2>Details</h2>
        <div class="table-card">
          <table>
            <thead><tr><th>Label</th><th>Details</th><th class="r">Amount</th><th>Split</th></tr></thead>
            <tbody>${renderRows(rows)}</tbody>
          </table>
        </div>
      </section>
    ` : ''}
    ${renderInfoSections(sections)}
    ${renderTables(tables)}
  </body>
</html>`;
}

function buildSocietyHelpers(prefs = {}) {
  const { fmtCur, fmtDate } = createFormatters(prefs);

  function monthLabel(monthKey, short = false) {
    const raw = String(monthKey || '').trim();
    const match = raw.match(/^(\d{4})-(\d{2})$/);
    if (!match) return raw || '-';
    const month = Number(match[2]);
    const year = Number(match[1]);
    return short
      ? `${MONTHS[month - 1] || ''} ${String(year).slice(-2)}`.trim()
      : `${MONTHS[month - 1] || ''} ${year}`.trim();
  }

  function compactMoney(value) {
    const amount = Number(value || 0);
    if (!amount) return '-';
    const abs = Math.abs(amount);
    if (abs >= 1000) {
      const compact = Math.round((abs / 1000) * 10) / 10;
      const text = Number.isInteger(compact) ? String(compact) : compact.toFixed(1).replace(/\.0$/, '');
      return `${amount < 0 ? '- ' : ''}Rs ${text}K`;
    }
    return fmtCur(amount).replace(/\s+/g, ' ');
  }

  function memberLabel(member) {
    const name = String(member?.member_name || '').trim() || 'Member';
    const unit = String(member?.unit_label || '').trim();
    return unit ? `${name} (${unit})` : name;
  }

  function memberPhoneDisplay(member) {
    const primary = String(member?.phone_number || '').trim();
    const extras = Array.isArray(member?.phone_numbers) ? member.phone_numbers : [];
    const phones = [...new Set([primary, ...extras].map((value) => String(value || '').trim()).filter(Boolean))];
    return phones.length ? phones.join(', ') : '-';
  }

  function sortUnitValue(unitLabel) {
    const raw = String(unitLabel || '').trim();
    const firstNumber = raw.match(/\d+/);
    return {
      primary: firstNumber ? Number(firstNumber[0]) : Number.MAX_SAFE_INTEGER,
      secondary: raw.toLowerCase(),
    };
  }

  function sortMembers(members) {
    return [...(members || [])].sort((a, b) => {
      const aIsShop = String(a?.property_type || '').toLowerCase() === 'shop' ? 1 : 0;
      const bIsShop = String(b?.property_type || '').toLowerCase() === 'shop' ? 1 : 0;
      if (aIsShop !== bIsShop) return aIsShop - bIsShop;
      const aUnit = sortUnitValue(a?.unit_label);
      const bUnit = sortUnitValue(b?.unit_label);
      if (aUnit.primary !== bUnit.primary) return aUnit.primary - bUnit.primary;
      if (aUnit.secondary !== bUnit.secondary) return aUnit.secondary.localeCompare(bUnit.secondary);
      return String(a?.member_name || '').localeCompare(String(b?.member_name || ''));
    });
  }

  function pdfShopRowsMode(detail = {}) {
    return String(detail?.society?.pdf_shops_mode || 'individual').trim().toLowerCase() === 'summary' ? 'summary' : 'individual';
  }

  function pdfShopSummaryText(detail = {}) {
    return String(detail?.society?.pdf_shops_summary_text || '').trim() || 'Shops Total';
  }

  function buildPdfShopSummaryMember(detail, members = [], monthKeys = []) {
    const shops = (members || []).filter((member) => String(member?.property_type || '').toLowerCase() === 'shop');
    if (!shops.length) return null;
    const keys = Array.isArray(monthKeys) ? monthKeys.filter(Boolean) : [];
    const combinedByMonth = {};
    keys.forEach((monthKey) => {
      combinedByMonth[monthKey] = shops.reduce((sum, member) => sum + Number((member?.contributions_by_month || {})[monthKey] || 0), 0);
    });
    const totalPaid = shops.reduce((sum, member) => sum + Number(member?.total_contributed || 0), 0);
    const monthAmount = keys.length
      ? keys.reduce((sum, monthKey) => sum + Number(combinedByMonth[monthKey] || 0), 0)
      : shops.reduce((sum, member) => sum + Number(member?.selected_month_amount || 0), 0);
    const paidCount = shops.filter((member) => Number(member?.selected_month_amount || 0) > 0).length;
    return {
      __pdf_shop_summary: true,
      member_name: pdfShopSummaryText(detail),
      unit_label: '',
      property_type: '',
      phone_number: '',
      phone_numbers: [],
      total_contributed: totalPaid,
      contributions_by_month: combinedByMonth,
      selected_month_amount: monthAmount,
      selected_month_paid_on: '',
      selected_month_notes: '',
      selected_month_status: paidCount > 0 ? 'paid' : 'pending',
      shop_member_count: shops.length,
      shop_paid_count: paidCount,
    };
  }

  function collapsePdfShopMembers(detail, members = [], monthKeys = []) {
    const rows = Array.isArray(members) ? members : [];
    if (pdfShopRowsMode(detail) !== 'summary') return sortMembers(rows);
    const shops = rows.filter((member) => String(member?.property_type || '').toLowerCase() === 'shop');
    if (!shops.length) return sortMembers(rows);
    const homes = rows.filter((member) => String(member?.property_type || '').toLowerCase() !== 'shop');
    const summaryRow = buildPdfShopSummaryMember(detail, shops, monthKeys);
    return sortMembers(summaryRow ? [...homes, summaryRow] : homes);
  }

  function pdfShopSummaryStatus(member) {
    if (!member?.__pdf_shop_summary) return '';
    const total = Number(member?.shop_member_count || 0);
    const paid = Number(member?.shop_paid_count || 0);
    if (!total) return 'Not paid';
    if (paid <= 0) return 'Not paid';
    if (paid >= total) return 'Paid';
    return `${paid}/${total} paid`;
  }

  function matrixScopeTotal(member, monthKeys = []) {
    return (monthKeys || []).reduce(
      (sum, monthKey) => sum + Number((member?.contributions_by_month || {})[monthKey] || 0),
      0
    );
  }

  function renderTable(columns, rows, options = {}) {
    const rawHtmlColumns = Array.isArray(options.rawHtmlColumns) ? options.rawHtmlColumns : [];
    const renderCell = (cell, index) => {
      const cls = [
        options.numericColumns?.includes(index) ? 'num' : '',
        options.centerColumns?.includes(index) ? 'center' : '',
        options.nowrapColumns?.includes(index) ? 'nowrap' : '',
        options.columnClasses?.[index] || '',
      ].filter(Boolean).join(' ');
      const content = rawHtmlColumns.includes(index) ? String(cell ?? '') : escapeHtml(cell);
      return `<td class="${cls}">${content}</td>`;
    };
    const footer = Array.isArray(options.footer) && options.footer.length
      ? `<tfoot>${options.footer.map((row) => `<tr>${row.map((cell, index) => renderCell(cell, index)).join('')}</tr>`).join('')}</tfoot>`
      : '';
    const colgroup = Array.isArray(options.columnWidths) && options.columnWidths.length
      ? `<colgroup>${options.columnWidths.map((width) => `<col style="width:${escapeHtml(width)}">`).join('')}</colgroup>`
      : '';
    return `
      <table class="${options.compact ? 'compact-table' : ''}">
        ${colgroup}
        <thead>
          <tr>${columns.map((column, index) => `<th class="${options.numericColumns?.includes(index) ? 'num' : options.centerColumns?.includes(index) ? 'center' : ''}">${escapeHtml(column)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${rows.map((row) => `<tr>${row.map((cell, index) => renderCell(cell, index)).join('')}</tr>`).join('')}
        </tbody>
        ${footer}
      </table>
    `;
  }

  function summaryCards(cards, options = {}) {
    const cols = Math.max(1, Math.min(cards.length, 5));
    return `
      <div class="cards ${options.className || ''}" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">
        ${cards.map((card) => `
          <div class="card ${card.tone || ''}">
            <div class="card-label">${escapeHtml(card.label)}</div>
            <div class="card-value">${escapeHtml(card.value)}</div>
            ${card.meta ? `<div class="card-meta">${escapeHtml(card.meta)}</div>` : ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderHero({ title, location, metaRight, period, cards = [] }) {
    const metaParts = [location || 'Location not added', metaRight || '', period || ''].filter(Boolean);
    return `
      <div class="hero">
        <div class="eyebrow"><i></i>Society Report · Expense Lite AI</div>
        <div class="title">${escapeHtml(title || 'Society')}</div>
        <div class="subtitle">${escapeHtml(metaParts.join(' · '))}</div>
      </div>
      ${cards.length ? summaryCards(cards, { className: 'hero-cards' }) : ''}
    `;
  }

  function renderSectionBand(leftTitle, rightTitle = '') {
    return `
      <div class="section-band">
        <div class="section-band-left">${escapeHtml(leftTitle)}</div>
        ${rightTitle ? `<div class="section-band-right">${escapeHtml(rightTitle)}</div>` : ''}
      </div>
    `;
  }

  // Society PDFs: always A4 portrait; colours come from the theme variables.
  function buildPdfShell({ hero, body }) {
    return `<!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>${pdfThemeVars()}
            ${pdfPageCss(pdfGeneratedLabel())}
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; color: var(--text); font-size: 10px; line-height: 1.4; margin: 0; background: #fff; }
            .hero { background: linear-gradient(120deg, var(--ink), var(--ink2)); color: var(--on-ink); border: 1px solid var(--ink-line); border-radius: 12px; padding: 14px 16px 13px; margin-bottom: 9px; break-inside: avoid; }
            .eyebrow { font-size: 8px; letter-spacing: .16em; text-transform: uppercase; color: var(--brand); font-weight: 800; display: flex; align-items: center; gap: 6px; }
            .eyebrow i { width: 7px; height: 7px; border-radius: 2px; background: var(--brand); display: inline-block; }
            .title { font-size: 19px; line-height: 1.15; font-weight: 800; margin-top: 6px; color: var(--on-ink); }
            .subtitle { margin-top: 3px; color: var(--on-ink2); font-size: 10.5px; }
            .cards { display: grid; gap: 7px; margin: 0 0 11px; }
            .card { background: #fff; border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 9px; padding: 8px 10px; break-inside: avoid; }
            .card.green { border-left-color: var(--good); }
            .card.red { border-left-color: var(--bad); }
            .card.blue { border-left-color: var(--info); }
            .card.neutral { border-left-color: #94A3B8; }
            .card-label { color: var(--muted); font-size: 7.5px; letter-spacing: .1em; text-transform: uppercase; font-weight: 800; }
            .card-value { font-size: 14px; line-height: 1.15; font-weight: 800; color: var(--text); margin-top: 3px; overflow-wrap: anywhere; }
            .card.green .card-value { color: var(--good); }
            .card.red .card-value { color: var(--bad); }
            .card.blue .card-value { color: var(--info); }
            .card.neutral .card-value { color: #475569; }
            .card-meta { color: var(--muted); font-size: 8px; margin-top: 2px; }
            .cards-large { margin-bottom: 10px; }
            .section-band { margin: 12px 0 6px; display: flex; align-items: baseline; justify-content: space-between; gap: 10px; break-after: avoid; page-break-after: avoid; }
            .section-band-left { font-size: 11.5px; font-weight: 800; color: var(--text); padding-left: 8px; border-left: 3px solid var(--accent); line-height: 1.2; }
            .section-band-right { color: var(--muted); font-size: 8.5px; text-align: right; }
            .months-note { color: var(--muted); font-size: 8.5px; margin: 0 0 6px; }
            .spacer { height: 4px; }
            .table-card { border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
            table { width: 100%; border-collapse: collapse; table-layout: auto; }
            thead { display: table-header-group; }
            tfoot { display: table-row-group; }
            tr, td, th { page-break-inside: avoid; }
            th { background: var(--soft); color: var(--accent-text); text-align: left; padding: 6px 8px; font-size: 7.8px; font-weight: 800; text-transform: uppercase; letter-spacing: .07em; border-bottom: 1.5px solid var(--accent); vertical-align: bottom; }
            td { border-bottom: 1px solid var(--line); padding: 5.5px 8px; vertical-align: top; color: var(--text); word-break: break-word; overflow-wrap: anywhere; }
            tbody tr:nth-child(even) td { background: var(--soft2); }
            tfoot td { background: var(--soft); color: var(--accent-text); font-weight: 800; border-top: 1px solid var(--accent); border-bottom: none; }
            .num { text-align: right; font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
            .center { text-align: center; }
            .nowrap { white-space: nowrap; }
            .compact-table th { padding: 4px 3px; font-size: 6.4px; letter-spacing: .02em; }
            .compact-table td { padding: 3.5px 3px; font-size: 7.4px; }
            .compact-table td.num { font-weight: 600; }
            .badge-paid { display: inline-block; min-width: 50px; text-align: center; border-radius: 999px; padding: 2px 7px; font-weight: 800; font-size: 8.5px; }
          </style>
          <style data-pdf-keep>
            .badge-paid.good { background: #E8F6EE; color: #15803D; }
            .badge-paid.avg { background: #FEF3D7; color: #B45309; }
            .badge-paid.low { background: #FDECEA; color: #C2410C; }
          </style>
        </head>
        <body>
          ${hero}
          ${body}
        </body>
      </html>
    `;
  }

  function expenseRows(expenses) {
    return (expenses || []).map((expense) => [
      fmtDate(expense.expense_date),
      expense.title || '-',
      expense.category || '-',
      expense.notes || '-',
      fmtCur(expense.amount || 0),
    ]);
  }

  function memberBalanceRows(detail) {
    const rows = Array.isArray(detail?.member_balances) ? detail.member_balances : [];
    let sourceRows = rows;
    if (pdfShopRowsMode(detail) === 'summary') {
      const shops = rows.filter((item) => String(item?.property_type || '').toLowerCase() === 'shop');
      if (shops.length) {
        const homes = rows.filter((item) => String(item?.property_type || '').toLowerCase() !== 'shop');
        sourceRows = [
          ...homes,
          {
            __pdf_shop_summary: true,
            member_name: pdfShopSummaryText(detail),
            unit_label: '',
            property_type: '',
            amount: shops.reduce((sum, item) => sum + Number(item?.amount || 0), 0),
            settled_amount: shops.reduce((sum, item) => sum + Number(item?.settled_amount || 0), 0),
            remaining_amount: shops.reduce((sum, item) => sum + Number(item?.remaining_amount || 0), 0),
            expense_count: shops.reduce((sum, item) => sum + Number(item?.expense_count || 0), 0),
            settlement_count: shops.reduce((sum, item) => sum + Number(item?.settlement_count || 0), 0),
          },
        ];
      }
    }
    return sourceRows.map((item) => [
      memberLabel(item),
      fmtCur(item.amount || 0),
      fmtCur(item.settled_amount || 0),
      fmtCur(item.remaining_amount || 0),
      String(Number(item.expense_count || 0)),
      String(Number(item.settlement_count || 0)),
    ]);
  }

  function memberSettlementRows(detail) {
    const rows = Array.isArray(detail?.member_balance_settlements) ? detail.member_balance_settlements : [];
    let sourceRows = rows;
    if (pdfShopRowsMode(detail) === 'summary') {
      const shops = rows.filter((item) => String(item?.property_type || '').toLowerCase() === 'shop');
      if (shops.length) {
        const homes = rows.filter((item) => String(item?.property_type || '').toLowerCase() !== 'shop');
        sourceRows = [
          ...homes,
          {
            __pdf_shop_summary: true,
            settlement_date: null,
            member_name: pdfShopSummaryText(detail),
            unit_label: '',
            property_type: '',
            settlement_mode: 'Mixed',
            notes: '-',
            amount: shops.reduce((sum, item) => sum + Number(item?.amount || 0), 0),
          },
        ];
      }
    }
    return sourceRows.map((item) => [
      fmtDate(item.settlement_date),
      memberLabel(item),
      item.settlement_mode || '-',
      item.notes || '-',
      fmtCur(item.amount || 0),
    ]);
  }

  function paidRatioClass(paidCount, paidBase) {
    const ratio = paidBase > 0 ? Number(paidCount || 0) / Number(paidBase || 0) : 0;
    if (ratio >= 0.7) return 'good';
    if (ratio >= 0.35) return 'avg';
    return 'low';
  }

  function monthSummaryRows(detail, paidBase, options = {}) {
    return (detail?.month_summary || []).map((row) => [
      monthLabel(row.month_key),
      options.coloredPaidColumn
        ? `<span class="badge-paid ${paidRatioClass(row.paid_count || 0, paidBase)}">${Number(row.paid_count || 0)}/${Number(paidBase || 0)}</span>`
        : `${Number(row.paid_count || 0)}/${Number(paidBase || 0)}`,
      fmtCur(row.collected || 0),
      fmtCur(row.spent || 0),
      fmtCur(row.balance || 0),
    ]);
  }

  function societyPeriodRange(detail) {
    const months = Array.isArray(detail?.month_summary)
      ? detail.month_summary.map((row) => row.month_key).filter(Boolean)
      : [];
    if (!months.length) return monthLabel(detail?.selected_month);
    const sorted = [...months].sort();
    if (sorted.length === 1) return monthLabel(sorted[0]);
    return `${monthLabel(sorted[0])} - ${monthLabel(sorted[sorted.length - 1])}`;
  }

  function selectedPeriodRange(monthKeys = []) {
    const filtered = (monthKeys || []).filter(Boolean).sort();
    if (!filtered.length) return 'No period';
    if (filtered.length === 1) return monthLabel(filtered[0]);
    return `${monthLabel(filtered[0])} - ${monthLabel(filtered[filtered.length - 1])}`;
  }

  function statCardsData(detail, mode = 'overall') {
    const totals = detail?.totals || {};
    if (mode === 'month') {
      return [
        { label: 'Total Collected', value: fmtCur(totals.selected_month_collected || 0), meta: `${Number(totals.selected_month_paid_count || 0)}/${Number(totals.member_count || 0)} paid`, tone: 'green' },
        { label: 'Total Expenses', value: fmtCur(totals.selected_month_spent || 0), meta: `${Number(totals.selected_month_expense_count || 0)} entries`, tone: 'red' },
        { label: 'Net Balance', value: fmtCur(totals.selected_month_balance || 0), meta: Number(totals.selected_month_balance || 0) >= 0 ? 'surplus' : 'deficit', tone: Number(totals.selected_month_balance || 0) >= 0 ? 'blue' : 'red' },
        { label: 'Net Bank Balance', value: fmtCur(totals.overall_balance || 0), meta: 'till today', tone: Number(totals.overall_balance || 0) >= 0 ? 'blue' : 'red' },
        { label: 'Members', value: String(Number(totals.member_count || 0)), meta: 'registered', tone: 'neutral' },
      ];
    }
    return [
      { label: 'Total Collected', value: fmtCur(totals.overall_collected || 0), meta: `+${Number(detail?.month_summary?.length || 0)} months`, tone: 'green' },
      { label: 'Total Expenses', value: fmtCur(totals.overall_spent || 0), meta: `${Array.isArray(detail?.expenses) ? detail.expenses.length : 0} entries`, tone: 'red' },
      { label: 'Net Balance', value: fmtCur(totals.overall_balance || 0), meta: Number(totals.overall_balance || 0) >= 0 ? 'surplus' : 'deficit', tone: 'blue' },
      { label: 'Members', value: String(Number(totals.member_count || 0)), meta: 'registered', tone: 'neutral' },
    ];
  }

  function filterMembers(detail, memberScope = 'all', matrixMonths = []) {
    const members = Array.isArray(detail?.members) ? detail.members : [];
    const months = matrixMonths.length ? matrixMonths : [String(detail?.selected_month || '')];
    const scopedAmount = (member) => months.reduce((sum, monthKey) => sum + Number((member?.contributions_by_month || {})[monthKey] || 0), 0);
    if (memberScope === 'paid') return members.filter((member) => scopedAmount(member) > 0);
    if (memberScope === 'unpaid') return members.filter((member) => scopedAmount(member) <= 0);
    return members;
  }

  function resolveExpenseScope(detail, scope = 'current', months = []) {
    const allExpenses = Array.isArray(detail?.expenses) ? detail.expenses : [];
    if (scope === 'all') return allExpenses;
    if (scope === 'selected') {
      const wanted = new Set((months || []).map((monthKey) => String(monthKey)));
      return allExpenses.filter((expense) => wanted.has(String(expense.month_key || expense.expense_date || '').slice(0, 7)));
    }
    return Array.isArray(detail?.month_expenses) ? detail.month_expenses : [];
  }

  function resolveSocietyFunctionExport(detail, options = {}) {
    const rows = Array.isArray(detail?.functions) ? detail.functions : [];
    const targetId = Number(options?.function_id || options?.functionId || options?.id || 0);
    const target = targetId
      ? rows.find((item) => Number(item?.id || 0) === targetId)
      : (options?.function && typeof options.function === 'object' ? options.function : null);
    if (!target) return null;
    return {
      target,
      contributors: Array.isArray(target?.contributors) ? target.contributors : [],
      expenses: Array.isArray(target?.expenses) ? target.expenses : [],
    };
  }

  return {
    fmtCur,
    fmtDate,
    monthLabel,
    compactMoney,
    memberLabel,
    memberPhoneDisplay,
    sortMembers,
    collapsePdfShopMembers,
    pdfShopSummaryStatus,
    matrixScopeTotal,
    renderTable,
    summaryCards,
    renderHero,
    renderSectionBand,
    buildPdfShell,
    expenseRows,
    memberBalanceRows,
    memberSettlementRows,
    monthSummaryRows,
    societyPeriodRange,
    selectedPeriodRange,
    statCardsData,
    filterMembers,
    resolveExpenseScope,
    resolveSocietyFunctionExport,
  };
}

function buildSocietyPdfHtml(action, detail = {}, options = {}, prefs = {}) {
  const {
    fmtCur,
    fmtDate,
    monthLabel,
    compactMoney,
    memberLabel,
    memberPhoneDisplay,
    sortMembers,
    collapsePdfShopMembers,
    pdfShopSummaryStatus,
    matrixScopeTotal,
    renderTable,
    summaryCards,
    renderHero,
    renderSectionBand,
    buildPdfShell,
    expenseRows,
    memberBalanceRows,
    memberSettlementRows,
    monthSummaryRows,
    societyPeriodRange,
    selectedPeriodRange,
    statCardsData,
    filterMembers,
    resolveExpenseScope,
    resolveSocietyFunctionExport,
  } = buildSocietyHelpers(prefs);

  if (action === 'month') {
    const monthKey = detail?.selected_month;
    const pdfMembers = collapsePdfShopMembers(detail, detail?.members || [], [String(monthKey || '').trim()]);
    const rows = pdfMembers.map((member) => [
      memberLabel(member),
      member.__pdf_shop_summary ? '-' : (member.property_type === 'shop' ? 'Shop' : 'Home'),
      member.unit_label || '-',
      memberPhoneDisplay(member),
      fmtCur(member.selected_month_amount || 0),
      member.__pdf_shop_summary ? '-' : (member.selected_month_paid_on ? createFormatters(prefs).fmtDate(member.selected_month_paid_on) : '-'),
      member.__pdf_shop_summary ? '-' : (member.selected_month_notes || '-'),
    ]);
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: `${Number(detail?.totals?.member_count || 0)} Members`,
        period: monthLabel(monthKey),
        cards: statCardsData(detail, 'month'),
      }),
      body: `
        ${renderSectionBand('Monthly Contributions', monthLabel(monthKey))}
        <div class="table-card">
          ${renderTable(['Member', 'Property', 'Unit', 'Phone', 'Amount', 'Paid On', 'Notes'], rows, {
            numericColumns: [4],
            centerColumns: [1, 2],
            nowrapColumns: [4, 5],
            columnWidths: ['22%', '9%', '10%', '19%', '12%', '12%', '16%'],
          })}
        </div>
      `,
    });
  }

  if (action === 'member_list') {
    const monthKey = String(detail?.selected_month || '').trim();
    const statusScope = String(options.status_scope || options.statusScope || 'all').trim().toLowerCase();
    const scopedMembers = statusScope === 'paid' || statusScope === 'unpaid'
      ? filterMembers(detail, statusScope, monthKey ? [monthKey] : [])
      : (detail?.members || []);
    const pdfMembers = collapsePdfShopMembers(detail, scopedMembers, monthKey ? [monthKey] : []);
    const statusLabel = statusScope === 'paid' ? 'Paid Members'
      : statusScope === 'unpaid' ? 'Unpaid Members'
      : 'Members';
    const rows = pdfMembers.map((member) => {
      const monthAmount = Number(member?.selected_month_amount || 0);
      return [
        memberLabel(member),
        member.__pdf_shop_summary ? '-' : (member.property_type === 'shop' ? 'Shop' : 'Home'),
        member.unit_label || '-',
        memberPhoneDisplay(member),
        fmtCur(monthAmount),
        member.__pdf_shop_summary ? '-' : (member.selected_month_paid_on ? createFormatters(prefs).fmtDate(member.selected_month_paid_on) : '-'),
        member.__pdf_shop_summary ? pdfShopSummaryStatus(member) : (monthAmount > 0 ? 'Paid' : 'Not paid'),
      ];
    });
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: `${rows.length} ${statusLabel.toLowerCase()}`,
        period: monthLabel(monthKey),
        cards: [
          { label: 'Members Shown', value: String(rows.length), meta: statusLabel, tone: 'neutral' },
          { label: 'Collected This Month', value: fmtCur(scopedMembers.reduce((sum, member) => sum + Number(member?.selected_month_amount || 0), 0)), meta: 'selected month', tone: 'green' },
          { label: 'Selected Month', value: monthLabel(monthKey), meta: 'current filter', tone: 'neutral' },
        ],
      }),
      body: `
        ${renderSectionBand(statusLabel, monthLabel(monthKey))}
        <div class="table-card">
          ${renderTable(['Member', 'Property', 'Unit', 'Phone', 'Amount', 'Paid On', 'Status'], rows, {
            numericColumns: [4],
            centerColumns: [1, 2, 6],
            nowrapColumns: [4, 5, 6],
            columnWidths: ['24%', '10%', '10%', '20%', '12%', '12%', '12%'],
          })}
        </div>
      `,
    });
  }

  if (action === 'mobile_month_v2') {
    const totals = detail?.totals || {};
    const monthKey = detail?.selected_month;
    const pdfMembers = collapsePdfShopMembers(detail, detail?.members || [], [String(monthKey || '').trim()]);
    const rows = pdfMembers.map((member) => [memberLabel(member), memberPhoneDisplay(member), fmtCur(member.selected_month_amount || 0)]);
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: `${Number(totals.member_count || 0)} Members`,
        period: monthLabel(monthKey),
        cards: statCardsData(detail, 'month').slice(0, 4),
      }),
      body: `
        ${renderSectionBand('Monthly Contributions', `${monthLabel(monthKey)} · ${Number(totals.member_count || 0)} registered`)}
        <div class="table-card">
          ${renderTable(['Member', 'Phone', 'Amount'], rows, {
            numericColumns: [2],
            columnWidths: ['52%', '28%', '20%'],
            footer: [['Total', '', fmtCur(pdfMembers.reduce((sum, member) => sum + Number(member.selected_month_amount || 0), 0))]],
          })}
        </div>
      `,
    });
  }

  if (action === 'mobile_month') {
    return buildSocietyPdfHtml('mobile_month_v2', detail, options, prefs);
  }

  if (action === 'mobile_month') {
    const monthKey = detail?.selected_month;
    const rows = sortMembers(detail?.members || []).map((member) => [
      memberLabel(member),
      member.unit_label || '-',
      memberPhoneDisplay(member),
      fmtCur(member.selected_month_amount || 0),
      member.selected_month_paid_on ? createFormatters(prefs).fmtDate(member.selected_month_paid_on) : '-',
    ]);
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: `${Number(detail?.totals?.member_count || 0)} Members`,
        period: monthLabel(monthKey),
        cards: statCardsData(detail, 'month'),
      }),
      body: `
        ${renderSectionBand('Monthly Contributions', `${monthLabel(monthKey)} • Mobile view`)}
        <div class="table-card">
          ${renderTable(['Member', 'House No.', 'Phone', 'Amount', 'Paid On'], rows, {
            numericColumns: [3],
            nowrapColumns: [3, 4],
            columnWidths: ['30%', '14%', '24%', '16%', '16%'],
          })}
        </div>
      `,
    });
  }

  if (action === 'function_detail') {
    const exportData = resolveSocietyFunctionExport(detail, options);
    if (!exportData) throw new Error('Function not found for PDF export.');
    const { target, contributors, expenses } = exportData;
    const banks = new Map();
    function account(name) {
      const key = String(name || '').trim();
      if (!banks.has(key)) banks.set(key, { received: 0, paid: 0 });
      return banks.get(key);
    }
    if (Array.isArray(target.bank_accounts)) target.bank_accounts.forEach(account);
    for (const entry of contributors) account(entry.bank_name).received += Math.round(Number(entry.amount || 0) * 100);
    for (const entry of expenses) account(entry.bank_name).paid += Math.round(Number(entry.amount || 0) * 100);
    const bankRows = Array.from(banks, ([name, { received, paid }]) => [
      name || 'Unassigned', fmtCur(received / 100), fmtCur(paid / 100), fmtCur((received - paid) / 100),
    ]);
    const rawStatus = String(target?.status || 'planned').trim();
    const statusLabel = rawStatus ? `${rawStatus.charAt(0).toUpperCase()}${rawStatus.slice(1)}` : 'Planned';
    const money = (entry) => Number(entry?.amount || 0);
    const collected = Number(target?.total_contribution ?? contributors.reduce((t, e) => t + money(e), 0));
    const spent = Number(target?.total_expense ?? expenses.reduce((t, e) => t + money(e), 0));
    const net = Number(target?.net_amount ?? (collected - spent));
    const budget = Number(target?.estimated_budget || 0);
    const conCount = Number(target?.contributor_count || contributors.length || 0);
    const expCount = Number(target?.expense_count || expenses.length || 0);
    const usedPct = budget > 0 ? Math.round(spent / budget * 100) : 0;
    const overBy = spent - budget;
    const pctOf = (v, max) => (max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0).toFixed(1);
    const bar = (v, max, tone) => `<div class="fn-bar"><i class="${tone}" style="width:${pctOf(v, max)}%"></i></div>`;
    const listedIn = contributors.reduce((t, e) => t + money(e), 0);
    const byAccount = Array.from(banks, ([name, { received }]) => ({ name: name || 'Unassigned', v: received / 100 })).filter((row) => row.v > 0).sort((x, y) => y.v - x.v);
    const accMax = Math.max(0, ...byAccount.map((row) => row.v));
    const memberRows = contributors.filter((e) => e?.contributor_type !== 'outside' && e?.member_id != null);
    const outsideRows = contributors.filter((e) => !(e?.contributor_type !== 'outside' && e?.member_id != null));
    const memberTotal = memberRows.reduce((t, e) => t + money(e), 0);
    const outsideTotal = outsideRows.reduce((t, e) => t + money(e), 0);
    const housesGave = new Set(memberRows.map((e) => e.member_id)).size;
    const totalHouses = Number(detail?.totals?.member_count || (Array.isArray(detail?.members) ? detail.members.length : 0) || 0);
    const top = [...contributors].sort((x, y) => money(y) - money(x)).slice(0, 6);
    const big = [...expenses].sort((x, y) => money(y) - money(x)).slice(0, 6);
    const dayMap = {};
    contributors.forEach((e) => { const k = String(e?.contributed_on || '').slice(0, 10); if (k) dayMap[k] = (dayMap[k] || 0) + money(e); });
    const dayKeys = Object.keys(dayMap).sort().slice(-16);
    const dayMax = Math.max(0, ...dayKeys.map((k) => dayMap[k]));
    const peakDay = dayKeys.reduce((best, k) => (dayMap[k] > (dayMap[best] || 0) ? k : best), dayKeys[0]);
    const rankRows = (rows, max, tone, nameFn) => rows.map((e) => `<div class="fn-rank"><div class="fn-rank-top"><span>${escapeHtml(nameFn(e))}</span><b class="${tone}">${escapeHtml(fmtCur(money(e)))}</b></div>${bar(money(e), max, tone)}</div>`).join('') || '<div class="fn-none">None yet</div>';
    const glance = (contributors.length || expenses.length) ? `
        ${renderSectionBand('At a Glance', 'Where the money came from and went')}
        <div class="fn-grid">
          <div class="fn-panel"><div class="fn-ph">Collected by account<b class="good">${escapeHtml(fmtCur(listedIn))}</b></div>
            ${byAccount.map((row) => `<div class="fn-rank"><div class="fn-rank-top"><span>${escapeHtml(row.name)} <em>${listedIn ? Math.round(row.v / listedIn * 100) : 0}%</em></span><b>${escapeHtml(fmtCur(row.v))}</b></div>${bar(row.v, accMax, 'good')}</div>`).join('') || '<div class="fn-none">No contributions yet</div>'}
          </div>
          <div class="fn-panel"><div class="fn-ph">Who gave</div>
            <div class="fn-split"><i style="width:${pctOf(memberTotal, memberTotal + outsideTotal)}%"></i></div>
            <div class="fn-who"><div class="m"><span>Members · ${memberRows.length}</span><b>${escapeHtml(fmtCur(memberTotal))}</b></div><div class="o"><span>Outside · ${outsideRows.length}</span><b>${escapeHtml(fmtCur(outsideTotal))}</b></div></div>
            <div class="fn-note">${housesGave}${totalHouses ? ` of ${totalHouses}` : ''} houses gave${conCount > contributors.length ? ` · ${contributors.length} of ${conCount} entries listed` : ''}</div>
          </div>
          <div class="fn-panel fn-wide"><div class="fn-ph">Collection by day<span>${peakDay ? `peak ${escapeHtml(fmtDate(peakDay))} · ${escapeHtml(fmtCur(dayMap[peakDay]))}` : ''}</span></div>
            ${dayKeys.length ? `<div class="fn-days">${dayKeys.map((k) => `<div class="fn-day"><em>${escapeHtml(compactMoney(dayMap[k]))}</em><i class="${k === peakDay ? 'peak' : ''}" style="height:${Math.max(3, dayMax ? dayMap[k] / dayMax * 56 : 3).toFixed(1)}px"></i><span>${Number(k.slice(8))}/${Number(k.slice(5, 7))}</span></div>`).join('')}</div>` : '<div class="fn-none">No dated contributions yet</div>'}
          </div>
          <div class="fn-panel"><div class="fn-ph">Top contributors</div>${rankRows(top, money(top[0]), 'good', (e) => [e?.member_name || e?.outside_name || '-', e?.contributor_type === 'outside' || e?.unit_label === 'Outside person' ? '' : e?.unit_label].filter(Boolean).join(' · '))}</div>
          <div class="fn-panel"><div class="fn-ph">Biggest expenses</div>${rankRows(big, money(big[0]), 'bad', (e) => e?.title || 'Expense')}</div>
        </div>
        <div class="spacer"></div>` : '';
    const fnStyles = `<style>
      .fn-budget { border: 1px solid var(--line); border-radius: 9px; padding: 8px 10px; margin: 0 0 4px; break-inside: avoid; }
      .fn-budget-top { display: flex; justify-content: space-between; font-size: 8.5px; color: var(--muted); margin-bottom: 5px; }
      .fn-budget-top b { color: var(--text); }
      .fn-budget-top b.bad { color: var(--bad); }
      .fn-bar { height: 6px; border-radius: 999px; background: var(--soft); overflow: hidden; }
      .fn-bar i { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
      .fn-bar i.good { background: var(--good); } .fn-bar i.bad { background: var(--bad); } .fn-bar i.warn { background: #C27C0E; }
      .fn-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
      .fn-panel { border: 1px solid var(--line); border-radius: 9px; padding: 8px 10px; break-inside: avoid; display: flex; flex-direction: column; gap: 5px; }
      .fn-wide { grid-column: 1 / -1; }
      .fn-ph { font-size: 9.5px; font-weight: 800; color: var(--text); display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
      .fn-ph span { font-size: 8px; font-weight: 600; color: var(--muted); }
      .fn-ph b.good, .fn-rank b.good { color: var(--good); } .fn-rank b.bad { color: var(--bad); }
      .fn-rank { display: flex; flex-direction: column; gap: 2px; }
      .fn-rank-top { display: flex; justify-content: space-between; gap: 8px; font-size: 8.5px; }
      .fn-rank-top span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fn-rank-top em { font-style: normal; color: var(--muted); font-size: 7.5px; }
      .fn-rank-top b { font-variant-numeric: tabular-nums; white-space: nowrap; }
      .fn-rank .fn-bar { height: 4px; }
      .fn-split { display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: #F0A33C; }
      .fn-split i { background: var(--good); }
      .fn-who { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
      .fn-who > div { border-radius: 7px; padding: 5px 7px; display: flex; flex-direction: column; }
      .fn-who .m { background: var(--soft); } .fn-who .o { background: #FDF1D8; }
      .fn-who span { font-size: 7.5px; font-weight: 700; color: var(--muted); } .fn-who b { font-size: 11px; color: var(--text); }
      .fn-note, .fn-none { font-size: 8px; color: var(--muted); }
      .fn-days { display: flex; align-items: flex-end; gap: 4px; height: 82px; border-bottom: 1px solid var(--line); padding-bottom: 12px; }
      .fn-day { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 2px; min-width: 0; position: relative; }
      .fn-day em { font-style: normal; font-size: 6.5px; color: var(--muted); }
      .fn-day i { width: 100%; max-width: 22px; border-radius: 3px 3px 0 0; background: var(--good); opacity: .45; display: block; }
      .fn-day i.peak { opacity: 1; }
      .fn-day span { position: absolute; bottom: -12px; font-size: 6.5px; color: var(--muted); }
    </style>`;
    return buildPdfShell({
      hero: renderHero({
        title: target?.function_name || 'Society Function',
        location: [detail?.society?.name || 'Society', detail?.society?.location].filter(Boolean).join(', '),
        metaRight: statusLabel,
        period: fmtDate(target?.function_date),
        cards: [
          { label: 'Collected', value: fmtCur(collected), meta: `${conCount} contributor${conCount === 1 ? '' : 's'}`, tone: 'green' },
          { label: 'Spent', value: fmtCur(spent), meta: `${expCount} expense${expCount === 1 ? '' : 's'}`, tone: 'red' },
          { label: 'Net', value: fmtCur(net), meta: net > 0 ? 'surplus' : net < 0 ? 'shortfall' : 'balanced', tone: net < 0 ? 'red' : 'green' },
          { label: 'Avg gift', value: conCount ? fmtCur(collected / conCount) : '—', meta: 'per contributor', tone: 'neutral' },
          { label: 'Budget', value: fmtCur(budget), meta: budget > 0 ? `${usedPct}% used` : 'not set', tone: usedPct > 100 ? 'red' : 'blue' },
        ],
      }),
      body: `
        ${fnStyles}
        ${budget > 0 ? `<div class="fn-budget"><div class="fn-budget-top"><span>Spent vs budget ${escapeHtml(fmtCur(budget))}</span><b class="${overBy > 0 ? 'bad' : ''}">${usedPct}% · ${escapeHtml(overBy > 0 ? `${fmtCur(overBy)} over budget` : `${fmtCur(-overBy)} left`)}</b></div>${bar(spent, budget, usedPct > 100 ? 'bad' : usedPct > 85 ? 'warn' : 'good')}</div>` : ''}
        ${glance}
        ${bankRows.length ? `
          ${renderSectionBand('Bank Summary', 'Received, paid and net per account')}
          <div class="table-card">
            ${renderTable(['Bank account', 'Received', 'Paid', 'Net amount'], bankRows, {
              numericColumns: [1, 2, 3],
              columnWidths: ['37%', '21%', '21%', '21%'],
            })}
          </div>
          <div class="spacer"></div>` : ''}
        ${renderSectionBand('Function Details', detail?.society?.location || 'Society module')}
        <div class="table-card">
          ${renderTable(['Field', 'Value'], [
            ['Function Name', target?.function_name || '-'],
            ['Function Date', fmtDate(target?.function_date)],
            ['Status', statusLabel],
            ['Estimated Budget', fmtCur(target?.estimated_budget || 0)],
            ['Total Contribution', fmtCur(target?.total_contribution || 0)],
            ['Total Expense', fmtCur(target?.total_expense || 0)],
            ['Net Amount', fmtCur(target?.net_amount || 0)],
            ['Contributor Count', String(Number(target?.contributor_count || contributors.length || 0))],
            ['Expense Count', String(Number(target?.expense_count || expenses.length || 0))],
            ['Image', target?.image_path ? 'Banner attached' : 'No image'],
            ['Notes', target?.notes || '-'],
          ], {
            columnWidths: ['28%', '72%'],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('Contributors', `${contributors.length} item(s)`)}
        <div class="table-card">
          ${renderTable(['Contributor', 'House No.', 'Phone', 'Contributed On', 'Amount', 'Received in', 'Notes'], [...contributors].sort((x, y) => String(y?.contributed_on || '').localeCompare(String(x?.contributed_on || ''))).map((entry) => [
            entry?.member_name || entry?.outside_name || '-',
            entry?.contributor_type === 'outside' ? 'Outside' : (entry?.unit_label || '-'),
            entry?.phone_number || '-',
            fmtDate(entry?.contributed_on),
            fmtCur(entry?.amount || 0),
            entry?.bank_name || 'Unassigned',
            entry?.notes || '-',
          ]), {
            numericColumns: [4],
            nowrapColumns: [3, 4],
            columnWidths: ['18%', '10%', '14%', '14%', '13%', '15%', '16%'],
            footer: [['', '', '', 'Total', fmtCur(contributors.reduce((sum, entry) => sum + Number(entry?.amount || 0), 0)), '', '']],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('Expenses', `${expenses.length} item(s)`)}
        <div class="table-card">
          ${renderTable(['Date', 'Title', 'Category', 'Notes', 'Amount', 'Paid from'], [...expenses].sort((x, y) => String(y?.expense_date || '').localeCompare(String(x?.expense_date || ''))).map((entry) => [
            fmtDate(entry?.expense_date),
            entry?.title || '-',
            entry?.category || '-',
            entry?.notes || '-',
            fmtCur(entry?.amount || 0),
            entry?.bank_name || 'Unassigned',
          ]), {
            numericColumns: [4],
            nowrapColumns: [0, 4],
            columnWidths: ['13%', '20%', '14%', '21%', '15%', '17%'],
            footer: [['', '', '', 'Total', fmtCur(expenses.reduce((sum, entry) => sum + Number(entry?.amount || 0), 0)), '']],
          })}
        </div>
      `,
    });
  }

  if (action === 'member') {
    const member = options.member || {};
    const balanceSummary = options.balance_summary || detail?.balance_summary || {};
    const settlements = Array.isArray(balanceSummary?.settlements) ? balanceSummary.settlements : [];
    const rows = (detail?.matrix_months || []).map((monthKey) => [
      monthLabel(monthKey),
      fmtCur((member?.contributions_by_month || {})[monthKey] || 0),
    ]);
    return buildPdfShell({
      hero: renderHero({
        title: memberLabel(member),
        location: detail?.society?.name || 'Society',
        metaRight: member?.property_type === 'shop' ? 'Shop' : 'Home',
        period: memberPhoneDisplay(member),
        cards: [
          { label: 'Total Contribution', value: fmtCur(member?.total_contributed || 0), meta: 'all months', tone: 'green' },
          { label: 'Gross Owed', value: fmtCur(balanceSummary?.gross_owed || 0), meta: 'paid by member', tone: 'blue' },
          { label: 'Settled', value: fmtCur(balanceSummary?.settled_amount || 0), meta: `${Number(balanceSummary?.settlement_count || 0)} settlement(s)`, tone: 'neutral' },
          { label: 'Remaining', value: fmtCur(balanceSummary?.remaining_amount || 0), meta: 'to settle', tone: Number(balanceSummary?.remaining_amount || 0) > 0 ? 'red' : 'green' },
        ],
      }),
      body: `
        ${renderSectionBand('Member Contribution Timeline', societyPeriodRange(detail))}
        <div class="table-card">
          ${renderTable(['Month', 'Contribution'], rows, {
            numericColumns: [1],
            nowrapColumns: [1],
            columnWidths: ['58%', '42%'],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('Member Ledger', 'Pocket-paid expense adjustments')}
        ${summaryCards([
          { label: 'Gross Owed', value: fmtCur(balanceSummary?.gross_owed || 0), meta: 'before adjustments', tone: 'green' },
          { label: 'Settled', value: fmtCur(balanceSummary?.settled_amount || 0), meta: 'already adjusted', tone: 'blue' },
          { label: 'Remaining', value: fmtCur(balanceSummary?.remaining_amount || 0), meta: 'bank still owes', tone: 'neutral' },
        ], { className: 'cards-large' })}
        <div class="table-card">
          ${renderTable(['Date', 'Mode', 'Notes', 'Amount'], settlements.map((item) => [
            createFormatters(prefs).fmtDate(item.settlement_date),
            item.settlement_mode || '-',
            item.notes || '-',
            fmtCur(item.amount || 0),
          ]), {
            numericColumns: [3],
            nowrapColumns: [0, 3],
            columnWidths: ['18%', '18%', '42%', '22%'],
            footer: [['', 'Settled Total', '', fmtCur(balanceSummary?.settled_amount || 0)]],
          })}
        </div>
      `,
    });
  }

  if (action === 'matrix') {
    const matrixMonths = (options.selectedMonths || []).length ? options.selectedMonths : (detail?.matrix_months || []);
    const memberScope = options.memberScope || 'all';
    const scopedMembers = filterMembers(detail, memberScope, matrixMonths);
    const pdfMembers = collapsePdfShopMembers(detail, scopedMembers, matrixMonths);
    const periodLabel = matrixMonths.length ? selectedPeriodRange(matrixMonths) : societyPeriodRange(detail);
    const rows = pdfMembers.map((member) => [
      memberLabel(member),
      ...matrixMonths.map((monthKey) => compactMoney((member.contributions_by_month || {})[monthKey] || 0)),
      fmtCur(matrixScopeTotal(member, matrixMonths)),
    ]);
    return buildPdfShell({
      hero: renderHero({
        title: 'Member Contribution Matrix',
        location: `${matrixMonths.length} months`,
        metaRight: `${scopedMembers.length} members`,
        period: periodLabel,
        cards: [
          { label: 'Collected', value: fmtCur(detail?.totals?.overall_collected || 0), meta: 'all months', tone: 'green' },
          { label: 'Expenses', value: fmtCur(detail?.totals?.overall_spent || 0), meta: 'society spend', tone: 'red' },
          { label: 'Net Balance', value: fmtCur(detail?.totals?.overall_balance || 0), meta: Number(detail?.totals?.overall_balance || 0) >= 0 ? 'surplus' : 'deficit', tone: 'blue' },
        ],
      }),
      body: `
        ${renderSectionBand('Contribution Matrix', periodLabel)}
        <div class="months-note">Months shown: ${escapeHtml(matrixMonths.map((monthKey) => monthLabel(monthKey, true)).join(', ') || 'No months selected')}</div>
        <div class="table-card">
          ${renderTable(['Member', ...matrixMonths.map((monthKey) => monthLabel(monthKey, true)), 'Total'], rows, {
            compact: true,
            numericColumns: [...matrixMonths.map((_, index) => index + 1), matrixMonths.length + 1],
            nowrapColumns: [...matrixMonths.map((_, index) => index + 1), matrixMonths.length + 1],
          })}
        </div>
      `,
    });
  }

  if (action === 'expenses') {
    const expenses = resolveExpenseScope(detail, options.scope || 'current', options.months || []);
    const monthKey = detail?.selected_month;
    const subtitle = options.scope === 'all'
      ? 'Till today'
      : options.scope === 'selected'
        ? `Selected months: ${((options.months || []).map((item) => monthLabel(item)).join(', ') || 'None')}`
        : `Current month: ${monthLabel(monthKey)}`;
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: 'Society Expenses',
        period: monthLabel(monthKey),
        cards: [
          { label: 'Spent This Month', value: fmtCur(detail?.totals?.selected_month_spent || 0), meta: `${(detail?.month_expenses || []).length} entries`, tone: 'red' },
          { label: 'Collected This Month', value: fmtCur(detail?.totals?.selected_month_collected || 0), meta: `${Number(detail?.totals?.selected_month_paid_count || 0)}/${Number(detail?.totals?.member_count || 0)} paid`, tone: 'green' },
          { label: 'Net Balance', value: fmtCur(detail?.totals?.selected_month_balance || 0), meta: Number(detail?.totals?.selected_month_balance || 0) >= 0 ? 'surplus' : 'deficit', tone: Number(detail?.totals?.selected_month_balance || 0) >= 0 ? 'blue' : 'red' },
          { label: 'Net Bank Balance', value: fmtCur(detail?.totals?.overall_balance || 0), meta: 'till today', tone: Number(detail?.totals?.overall_balance || 0) >= 0 ? 'blue' : 'red' },
        ],
      }),
      body: `
        ${renderSectionBand('All Expenses', subtitle)}
        <div class="table-card">
          ${renderTable(['Date', 'Title', 'Category', 'Notes', 'Amount'], expenseRows(expenses), {
            numericColumns: [4],
            nowrapColumns: [0, 4],
            columnWidths: ['15%', '25%', '18%', '24%', '18%'],
            footer: [['', 'Total Expenses', '', '', fmtCur(expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0))]],
          })}
        </div>
      `,
    });
  }

  if (action === 'report') {
    const allExpenses = Array.isArray(detail?.expenses) ? detail.expenses : [];
    const balanceRows = memberBalanceRows(detail);
    const settlementRows = memberSettlementRows(detail);
    return buildPdfShell({
      hero: renderHero({
        title: detail?.society?.name || 'Society',
        location: detail?.society?.location || 'Not added',
        metaRight: `${Number(detail?.totals?.member_count || 0)} Members`,
        period: societyPeriodRange(detail),
        cards: statCardsData(detail, 'overall'),
      }),
      body: `
        ${renderSectionBand('Monthly Summary', 'Collection & expense report')}
        <div class="table-card">
          ${renderTable(['Month', 'Paid Members', 'Collected', 'Expenses', 'Balance'], monthSummaryRows(detail, detail?.totals?.member_count || 0, { coloredPaidColumn: true }), {
            numericColumns: [2, 3, 4],
            rawHtmlColumns: [1],
            nowrapColumns: [2, 3, 4],
            columnWidths: ['20%', '18%', '21%', '21%', '20%'],
            footer: [['All Time Total', '-', fmtCur(detail?.totals?.overall_collected || 0), fmtCur(detail?.totals?.overall_spent || 0), fmtCur(detail?.totals?.overall_balance || 0)]],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('All Expenses', 'Till today')}
        <div class="table-card">
          ${renderTable(['Date', 'Description', 'Category', 'Amount'], allExpenses.map((expense) => [
            createFormatters(prefs).fmtDate(expense.expense_date),
            expense.title || '-',
            expense.category || '-',
            fmtCur(expense.amount || 0),
          ]), {
            numericColumns: [3],
            nowrapColumns: [0, 3],
            columnWidths: ['17%', '41%', '20%', '22%'],
            footer: [['', 'Total Expenses', '', fmtCur(allExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0))]],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('Member Ledger', 'Gross, settled and remaining')}
        <div class="table-card">
          ${renderTable(['Member', 'Gross Owed', 'Settled', 'Remaining', 'Expenses', 'Settlements'], balanceRows, {
            numericColumns: [1, 2, 3, 4, 5],
            nowrapColumns: [1, 2, 3, 4, 5],
            columnWidths: ['30%', '14%', '14%', '14%', '14%', '14%'],
            footer: [['Totals', fmtCur(detail?.totals?.member_owed_gross_total || 0), fmtCur(detail?.totals?.member_settled_total || 0), fmtCur(detail?.totals?.member_owed_total || 0), '', '']],
          })}
        </div>
        <div class="spacer"></div>
        ${renderSectionBand('Settlement History', 'How balances were adjusted')}
        <div class="table-card">
          ${renderTable(['Date', 'Member', 'Mode', 'Notes', 'Amount'], settlementRows, {
            numericColumns: [4],
            nowrapColumns: [0, 4],
            columnWidths: ['16%', '24%', '16%', '26%', '18%'],
            footer: [['', '', '', 'Settled Total', fmtCur(detail?.totals?.member_settled_total || 0)]],
          })}
        </div>
      `,
    });
  }

  if (action === 'custom') {
    return buildSocietyCustomMobilePdf(detail, options, prefs, buildSocietyHelpers(prefs));
  }

  if (action === 'map') {
    const society = detail?.society || {};
    const preset = sharedSocietyMapPreset(society);
    if (!preset) throw new Error('Map layout is not configured for this society.');
    const units = sharedBuildMapUnits(society);
    const cards = statCardsData(detail, 'month');
    // Portrait A4: the map spans the page width under a row of stats.
    const mapWidth = 728;
    const mapHeight = 700;
    const scale = Math.min(mapWidth / Number(preset.width || 900), mapHeight / Number(preset.height || 780));
    const roadsHtml = (preset.roads || []).map((road) => {
      const style = [
        `left:${road.x * scale}px`,
        `top:${road.y * scale}px`,
        `width:${road.w * scale}px`,
        `height:${road.h * scale}px`,
      ].join(';');
      return `<div class="map-road ${road.vertical ? 'vertical' : ''}" style="${style}"><span>${escapeHtml(road.label || 'ROAD')}</span></div>`;
    }).join('');
    const diagRoadsHtml = (preset.diagRoads || []).map((road) => {
      const style = [
        `left:${(road.cx - (road.w / 2)) * scale}px`,
        `top:${(road.cy - (road.h / 2)) * scale}px`,
        `width:${road.w * scale}px`,
        `height:${road.h * scale}px`,
        `transform:rotate(${Number(road.deg || 0)}deg)`,
      ].join(';');
      return `<div class="map-road" style="${style}"><span>${escapeHtml(road.label || 'ROAD')}</span></div>`;
    }).join('');
    const parksHtml = (preset.parks || []).map((park) => {
      const style = [
        `left:${park.x * scale}px`,
        `top:${park.y * scale}px`,
        `width:${park.w * scale}px`,
        `height:${park.h * scale}px`,
      ].join(';');
      return `<div class="map-park" style="${style}"><span>${escapeHtml(park.label || 'PARK')}</span></div>`;
    }).join('');
    const unitsHtml = units.map((unit) => {
      const member = sharedMapMemberForUnit(detail?.members || [], unit.plotNo, unit.floorCode, unit.kind, unit.plotLabel);
      const status = sharedMapUnitStatus(member, false);
      const title = unit.floorCode ? `${unit.plotLabel} ${unit.floorCode}` : unit.plotLabel;
      const floor = unit.floorCode ? `<div class="plot-floor">${escapeHtml(unit.floorCode)}</div>` : '';
      return `
        <div class="plot ${status} ${unit.kind}" style="left:${unit.x * scale}px;top:${unit.y * scale}px;width:${unit.w * scale}px;height:${unit.h * scale}px">
          <div class="plot-label">${escapeHtml(title)}</div>
          ${floor}
        </div>
      `;
    }).join('');
    const cardsHtml = cards.map((card) => `
      <div class="map-stat ${card.tone}">
        <div class="map-stat-label">${escapeHtml(card.label)}</div>
        <div class="map-stat-value">${escapeHtml(card.value)}</div>
      </div>
    `).join('');
    const legendItems = [
      { cls: 'paid', label: 'Paid' },
      { cls: 'unpaid', label: 'Not Paid' },
      { cls: 'blank', label: 'Empty Plot' },
    ].map((item) => `<div class="legend-item"><span class="legend-chip ${item.cls}"></span>${escapeHtml(item.label)}</div>`).join('');
    const subtitle = `${society.location || 'Location'} · Selected month: ${monthLabel(detail?.selected_month || '')}`;
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <style>
            ${pdfThemeVars()}
            @page { size: A4 portrait; margin: 8mm; }
            * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body { margin: 0; font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; color: var(--text); background: #fff; }
            .sheet { width: 100%; }
            .header { background: linear-gradient(120deg, var(--ink), var(--ink2)); color: var(--on-ink); border: 1px solid var(--ink-line); border-radius: 12px; padding: 13px 16px; margin-bottom: 9px; display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; }
            .eyebrow { font-size: 8px; letter-spacing: .16em; text-transform: uppercase; color: var(--brand); font-weight: 800; }
            .title { font-size: 19px; font-weight: 800; color: var(--on-ink); line-height: 1.15; margin-top: 5px; }
            .meta { margin-top: 3px; color: var(--on-ink2); font-size: 10px; }
            .legend { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; justify-content: flex-end; background: #fff; border-radius: 999px; padding: 5px 11px; }
            .legend-item { display: flex; align-items: center; gap: 5px; color: #334155; font-size: 9px; font-weight: 700; }
            .layout { display: block; }
            .stats-panel { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 7px; margin-bottom: 10px; }
            .map-stat { background: #fff; border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 9px; padding: 8px 10px; }
            .map-stat.green { border-left-color: var(--good); }
            .map-stat.red { border-left-color: var(--bad); }
            .map-stat.blue { border-left-color: var(--info); }
            .map-stat.neutral { border-left-color: #94A3B8; }
            .map-stat-label { color: var(--muted); font-size: 7.5px; line-height: 1.25; letter-spacing: .08em; text-transform: uppercase; font-weight: 800; }
            .map-stat-value { margin-top: 3px; font-size: 13px; line-height: 1.15; font-weight: 800; color: var(--text); overflow-wrap: anywhere; }
            .map-stat.green .map-stat-value { color: var(--good); }
            .map-stat.red .map-stat-value { color: var(--bad); }
            .map-stat.blue .map-stat-value { color: var(--info); }
            .map-stat.neutral .map-stat-value { color: #475569; }
          </style>
          <style data-pdf-keep>
            .legend-chip { width: 14px; height: 14px; border-radius: 3px; border: 1px solid #4d6d5d; display: inline-block; }
            .legend-chip.paid { background: #a9ca8f; border-color: #4f7b56; }
            .legend-chip.unpaid { background: #e7a192; border-color: #b56454; }
            .legend-chip.blank { background: repeating-linear-gradient(-45deg, #fffef8, #fffef8 5px, #e5d8b9 5px, #e5d8b9 8px); border-color: #b59d6d; }
            .map-panel { position: relative; width: ${Math.ceil(Number(preset.width || 900) * scale)}px; height: ${Math.ceil(Number(preset.height || 780) * scale)}px; margin: 0 auto; border-radius: 12px; background: #f5f0e3; border: 1px solid #e3d8bf; overflow: hidden; }
            .map-road, .map-park, .plot { position: absolute; display: flex; align-items: center; justify-content: center; text-align: center; }
            .map-road { background: #e9ddc6; border: 1px solid #d0c0a1; color: #997947; font-size: 9px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
            .map-road.vertical span, .map-park span { transform: rotate(-90deg); white-space: nowrap; }
            .map-park { background: #b9d3a1; border: 1px solid #5d8157; color: #466445; font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
            .plot { border: 1px solid #4f6e5f; background: #fffdf8; color: #23463d; flex-direction: column; padding: 1px; }
            .plot.paid { background: #a9ca8f; }
            .plot.unpaid { background: #e7a192; }
            .plot.blank { background: repeating-linear-gradient(-45deg, #fffef8, #fffef8 5px, #eadfca 5px, #eadfca 8px); }
            .plot.shop { font-size: 7px; }
            .plot-label { font-size: 9px; line-height: 1.1; font-weight: 900; }
            .plot-floor { font-size: 6.5px; line-height: 1; margin-top: 1px; font-weight: 800; }
          </style>
        </head>
        <body>
          <div class="sheet">
            <div class="header">
              <div>
                <div class="eyebrow">Society Map · Expense Lite AI</div>
                <div class="title">${escapeHtml(`${society.name || 'Society'} Map`)}</div>
                <div class="meta">${escapeHtml(subtitle)}</div>
              </div>
              <div class="legend">${legendItems}</div>
            </div>
            <div class="layout">
              <div class="stats-panel">${cardsHtml}</div>
              <div class="map-panel">
                ${roadsHtml}
                ${diagRoadsHtml}
                ${parksHtml}
                ${unitsHtml}
              </div>
            </div>
          </div>
        </body>
      </html>
    `;
  }

  throw new Error('Unknown society PDF action.');
}

module.exports = {
  buildReportPdfHtml,
  buildStructuredPdfHtml,
  buildSocietyPdfHtml,
};
