'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { finalizePdfHtml, pdfThemeVars, PALETTES } = require('../utils/pdf-theme');
const { buildStructuredPdfHtml, buildSocietyPdfHtml, buildReportPdfHtml } = require('../utils/shared-pdf-html');
const { IDS } = require('../public/js/theme-colors');

const sample = () => buildStructuredPdfHtml({
  title: 'Report', subtitle: 'Sub', landscape: true,
  totals: { cards: [{ label: 'Paid', value: '₹10.00', color: 'green' }] },
  tables: [
    { title: 'Items', columns: ['Date', 'Name', 'Amount'], rows: [['01 Jan 2027', 'Rent', '₹18,000.00'], ['Total', '', '₹18,000.00']] },
    { title: 'Wide', columns: Array.from({ length: 12 }, (_, i) => `C${i}`), rows: [Array.from({ length: 12 }, (_, i) => String(i))] },
  ],
});

test('every theme has a complete print palette', () => {
  for (const id of IDS) {
    assert.ok(PALETTES[id], id);
    for (const key of ['ink', 'ink2', 'onInk', 'brand', 'accent', 'accentText', 'soft', 'soft2', 'line', 'text', 'muted']) assert.ok(PALETTES[id][key], `${id}.${key}`);
  }
});

test('structured PDFs are portrait, even when a report asks for landscape', () => {
  const html = sample();
  assert.match(html, /size: A4 portrait/);
  assert.doesNotMatch(html, /landscape/);
  assert.match(html, /counter\(pages\)/, 'page numbers in the footer');
});

test('structured tables right-align amounts, mark totals and shrink wide tables', () => {
  const html = sample();
  assert.match(html, /<td class="num">₹18,000.00<\/td>/);
  assert.match(html, /<th colspan="1" rowspan="1" class="r">Amount<\/th>/);
  assert.match(html, /<tr class="total">/);
  assert.match(html, /<table class="xdense">/);
  assert.match(html, /class="kpi good"/);
  assert.match(buildReportPdfHtml({ title: 'T', rows: [{ primary: 'a', secondary: 'b', amount: '₹1.00', meta: '' }] }), /size: A4 portrait/);
});

test('society PDFs and the society map are portrait', () => {
  const detail = { society: { name: 'S', map_layout_key: 'raman_enclave_v1' }, members: [], totals: {}, matrix_months: ['2027-01'], month_summary: [] };
  for (const action of ['month', 'member_list', 'matrix', 'expenses', 'report', 'mobile_month', 'map']) {
    const html = finalizePdfHtml(buildSocietyPdfHtml(action, detail, {}), 'forest');
    assert.match(html, /A4 portrait/, action);
    assert.doesNotMatch(html, /A4 landscape/, action);
  }
});

test('forest output keeps the Forest colours', () => {
  const html = finalizePdfHtml(sample(), 'forest');
  assert.ok(html.includes(pdfThemeVars('forest')));
});

test('a light theme swaps the variables and converts colours a template writes directly', () => {
  const html = finalizePdfHtml(`<style>${pdfThemeVars()} .hero{background:#205b40;color:#fff}</style>`
    + '<style data-pdf-keep>.plot.paid{background:#4f7b56}</style><div style="color:#205b40">x</div>', 'ocean');
  assert.ok(html.includes(pdfThemeVars('ocean')));
  assert.doesNotMatch(html.split('data-pdf-keep')[0], /#205b40/i, 'brand green converted in the style block');
  assert.match(html, /\.plot\.paid\{background:#4f7b56\}/, 'kept block untouched');
  assert.doesNotMatch(html, /style="color:#205b40"/i, 'inline style converted');
});

test('Midnight prints on white: dark greens become slate, the page stays light', () => {
  const html = finalizePdfHtml(`<style>${pdfThemeVars()} .hero{background:#205b40} body{background:#fff} .soft{background:#edf4ef}</style>`, 'midnight');
  assert.ok(html.includes(pdfThemeVars('midnight')));
  assert.doesNotMatch(html, /#205b40/i);
  assert.match(html, /body\{background:#fff\}/);
  assert.match(html, /\.soft\{background:#edf4ef\}/);
});

test('PDF routes use the theme the client shows, else the saved one', () => {
  const src = fs.readFileSync(path.join(__dirname, '../routes/api.js'), 'utf8');
  assert.match(src, /async function resolvePdfTheme\(req\)/);
  assert.match(src, /getUserTheme\(req\.session\.userId\)/);
  assert.match(src, /res\.json\(\{ html: finalizePdfHtml\(html, await resolvePdfTheme\(req\)\) \}\)/);
  assert.match(src, /html = finalizePdfHtml\(html, await resolvePdfTheme\(req\)\);\s*const result = await generatePdfFileFromHtml/);
  const pdfJs = fs.readFileSync(path.join(__dirname, '../public/js/pdf.js'), 'utf8');
  assert.equal((pdfJs.match(/theme: window\.AppTheme\?\.current/g) || []).length, 2);
});
