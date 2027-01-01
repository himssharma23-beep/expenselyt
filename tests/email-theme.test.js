'use strict';

// Emails: modern layout, coloured in the recipient's theme (looked up by email, Forest otherwise).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { IDS } = require('../public/js/theme-colors');

// Load the mailer with a fake SMTP transport and a fake theme lookup: no network, no database.
function loadMailer(themeFor) {
  const saved = { ...process.env };
  Object.assign(process.env, { SMTP_HOST: 'smtp.test', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p', EMAIL_WELCOME_ENABLED: 'true' });
  const themePath = require.resolve('../db/user-theme.js');
  const mailerPath = require.resolve('../utils/mailer.js');
  const oldTheme = require.cache[themePath];
  delete require.cache[mailerPath];
  require.cache[themePath] = { id: themePath, filename: themePath, loaded: true, exports: { getUserThemeByEmail: async (email) => themeFor(email) } };
  const nodemailer = require('nodemailer');
  const realCreate = nodemailer.createTransport;
  const sent = [];
  nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); } });
  const mailer = require('../utils/mailer.js');
  const restore = () => {
    nodemailer.createTransport = realCreate;
    if (oldTheme) require.cache[themePath] = oldTheme; else delete require.cache[themePath];
    delete require.cache[mailerPath];
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  };
  return { mailer, sent, restore };
}

const SAMPLES = (M) => [
  () => M.sendPasswordResetEmail({ to: 'u@x.test', name: 'Asha', resetLink: 'https://e.test/r?t=1', resetCode: '123456' }),
  () => M.sendWelcomeEmail({ to: 'u@x.test', name: 'Asha' }),
  () => M.sendAdminNewUserEmail({ user: { display_name: 'Asha', username: 'asha', email: 'u@x.test' } }),
  () => M.sendPhoneLoginHelpEmail({ phone: '+1', email: 'u@x.test', name: 'Asha', note: 'help' }),
  () => M.sendVideoSeasonAccessRequestEmail({ requesterName: 'Asha', requesterEmail: 'u@x.test', seriesTitle: 'S', seasonLabel: '1' }),
  () => M.sendContactEmail({ name: 'Asha', email: 'u@x.test', subject: 'Hi', message: 'Hello' }),
  () => M.sendContactAckEmail({ to: 'u@x.test', name: 'Asha', subject: 'Hi' }),
  () => M.sendSplitSharedEmail({ to: 'u@x.test', ownerName: 'Ravi', recipientName: 'Asha', sessionTitle: 'Dinner', divideDate: '2027-01-01', totalAmount: 900, yourShare: 300, itemCount: 3 }),
  () => M.sendTripLinkedEmail({ to: 'u@x.test', ownerName: 'Ravi', recipientName: 'Asha', tripName: 'Goa', startDate: '2027-01-05', permission: 'edit' }),
  () => M.sendTripFinalizedEmail({ to: 'u@x.test', recipientName: 'Asha', tripName: 'Goa', ownerName: 'Ravi', summaryLines: [{ label: 'Total', value: 1000, is_money: true }] }),
  () => M.sendMonthlyPlannerSummaryEmail({ to: 'u@x.test', name: 'Asha', monthLabel: 'January 2027', currentDue: 100, projectedDue: 200, bankBalance: 50, spendable: 40, afterAll: -50 }),
  () => M.sendTrackerMonthSummaryEmail({ to: 'u@x.test', name: 'Asha', trackerName: 'Milk', monthLabel: 'Dec', totalAmount: 900, totalQty: 30, autoDays: 28, editedDays: 2 }),
  () => M.sendRecurringAppliedEmail({ to: 'u@x.test', name: 'Asha', monthLabel: 'Jan', entries: [{ label: 'Rent', amount: 100 }] }),
  () => M.sendTrackerExpenseAppliedEmail({ to: 'u@x.test', name: 'Asha', trackerName: 'Milk', sourceMonthLabel: 'Dec', expenseMonthLabel: 'Jan', amount: 900 }),
  () => M.sendLiveSplitInviteEmail({ to: 'u@x.test', inviterName: 'Ravi', inviteLink: 'https://e.test/i' }),
  () => M.sendLiveSplitTripCreatedEmail({ to: 'u@x.test', ownerName: 'Ravi', recipientName: 'Asha', tripName: 'Goa', startDate: '2027-01-05' }),
  () => M.sendLiveSplitMonthlySummaryEmail({ to: 'u@x.test', name: 'Asha', month: '2026-12', oweToMe: 10, iOwe: 5, net: 5, topRows: [{ name: 'Ravi', amount: 10 }] }),
  () => M.sendFixedDepositReminderEmail({ to: 'u@x.test', name: 'Asha', bankName: 'HDFC', daysUntilMaturity: 3, maturityAmount: 110, interestAmount: 10 }),
  () => M.sendTenantPaymentRequestEmail({ to: 'u@x.test', ownerName: 'Asha', tenantName: 'Ravi', requestedAmount: 10, totalAmount: 10 }),
  () => M.sendSocietyPaymentRequestEmail({ to: 'u@x.test', ownerName: 'Asha', memberName: 'Ravi', requestedAmount: 10, monthlyDue: 10 }),
];

test('every email renders in every theme with the theme colours and logo', async () => {
  let theme = 'forest';
  const { mailer, sent, restore } = loadMailer(() => theme);
  try {
    for (const id of IDS) {
      theme = id;
      const palette = mailer.EMAIL_PALETTES[id];
      for (const send of SAMPLES(mailer)) {
        sent.length = 0;
        const res = await send();
        assert.equal(res.sent, true);
        assert.equal(res.theme, id);
        const { html, text } = sent[0];
        assert.doesNotMatch(html, /%%E:|%%THEME/, 'no unpainted colour tokens');
        assert.ok(html.includes(palette.ink) && html.includes(palette.accent), `${id} colours used`);
        assert.ok(html.includes(`/email/logo-${id}.png`), `${id} logo`);
        assert.match(html, /max-width:600px/);
        assert.doesNotMatch(text, /<[a-z]/i);
        assert.doesNotMatch(text, /DOCTYPE|color-scheme/);
      }
    }
  } finally { restore(); }
});

test('email colours come from the recipient; unknown recipients and lookup failures get Forest', async () => {
  const { mailer, sent, restore } = loadMailer((email) => {
    if (email === 'boom@x.test') throw new Error('db down');
    return email === 'plum@x.test' ? 'plum' : 'forest';
  });
  try {
    await mailer.sendContactAckEmail({ to: 'plum@x.test', name: 'A', subject: 'S' });
    assert.ok(sent[0].html.includes(mailer.EMAIL_PALETTES.plum.ink));
    await mailer.sendContactAckEmail({ to: 'boom@x.test', name: 'A', subject: 'S' });
    assert.ok(sent[1].html.includes(mailer.EMAIL_PALETTES.forest.ink));
    assert.equal(await mailer.resolveEmailTheme('boom@x.test'), 'forest');
  } finally { restore(); }
});

test('user text is escaped and can never become a colour token', async () => {
  const { mailer, sent, restore } = loadMailer(() => 'ocean');
  try {
    await mailer.sendContactEmail({ name: '<b>x</b>', email: 'u@x.test', subject: 'Hi', message: 'token %%E:accent%% here' });
    const { html, text } = sent[0];
    assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
    assert.ok(html.includes('token &#37;&#37;E:accent&#37;&#37; here'));
    assert.match(text, /token %%E:accent%% here/);
  } finally { restore(); }
});

test('money emails lead with summary cards in meaning colours', async () => {
  const { mailer, sent, restore } = loadMailer(() => 'graphite');
  try {
    await mailer.sendLiveSplitMonthlySummaryEmail({ to: 'u@x.test', name: 'A', month: '2026-12', oweToMe: 10, iOwe: 5, net: -5 });
    const html = sent[0].html;
    assert.match(html, /Owed to you/);
    assert.ok(html.includes('color:#15803D') && html.includes('color:#C2410C'));
  } finally { restore(); }
});

test('theme lookup by email and the themed email logos exist', () => {
  const src = fs.readFileSync(path.join(root, 'db/user-theme.js'), 'utf8');
  assert.match(src, /async function getUserThemeByEmail\(email\)/);
  assert.match(src, /lower\(u\.email\) = lower\(\$1\) AND u\.deleted_at IS NULL/);
  for (const id of IDS) assert.ok(fs.statSync(path.join(root, 'public/email', `logo-${id}.png`)).size > 1000, id);
});
