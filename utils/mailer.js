const nodemailer = require('nodemailer');
const { normalizeTheme, DEFAULT_THEME } = require('../public/js/theme-colors');

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'expenselyt@gmail.com';
const APP_BASE_URL = process.env.APP_BASE_URL || 'http://localhost:3000';
const EMAIL_FROM_NAME = process.env.SMTP_FROM_NAME || 'Expense Lite AI';

function isEmailEnabled() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function isWelcomeEmailEnabled() {
  return String(process.env.EMAIL_WELCOME_ENABLED || '').toLowerCase() === 'true';
}

function getTransport() {
  if (!isEmailEnabled()) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

// ── Theme ───────────────────────────────────────────────────────────────────────────────────────
// Every email is coloured in the theme its recipient picked in the app (Profile › Appearance), looked
// up by the recipient's email address; people without an account get Forest. Emails always sit on a
// light page with a white card (Midnight too: a near-black header with emerald accents), because many
// email apps recolour or break dark emails. Templates write colours as %%E:name%% tokens; paintEmail()
// fills them in for the theme.
const EMAIL_PALETTES = {
  forest: {
    page: '#EEF3F0', ink: '#15472F', ink2: '#1F6B47', onInk: '#FFFFFF', onInk2: '#CFE3D7', brand: '#F2CD72', onBrand: '#3B2A05',
    accent: '#1B5E3F', onAccent: '#FFFFFF', accentText: '#17573A', soft: '#EAF4EE', soft2: '#F6FAF7', line: '#DDE7E1', text: '#18241E', body: '#35443B', muted: '#6A786F',
  },
  midnight: {
    page: '#ECEFF3', ink: '#0B0F14', ink2: '#1C2633', onInk: '#F1F5F9', onInk2: '#AAB4C2', brand: '#34D399', onBrand: '#062A1C',
    accent: '#0E9F6E', onAccent: '#FFFFFF', accentText: '#0B7A56', soft: '#E9F8F1', soft2: '#F7F9FB', line: '#E2E8F0', text: '#111827', body: '#334155', muted: '#64748B',
  },
  ocean: {
    page: '#EDF2F9', ink: '#1E3A6E', ink2: '#2A5597', onInk: '#FFFFFF', onInk2: '#C9D8EE', brand: '#7CC4FA', onBrand: '#0B2545',
    accent: '#2563B0', onAccent: '#FFFFFF', accentText: '#1E4A8C', soft: '#EAF1FB', soft2: '#F6F9FD', line: '#DCE5F1', text: '#14213A', body: '#34415A', muted: '#64708A',
  },
  plum: {
    page: '#F2EFF8', ink: '#3F2A6B', ink2: '#5B3F96', onInk: '#FFFFFF', onInk2: '#D6CCEA', brand: '#F4B860', onBrand: '#3A2205',
    accent: '#6A4BB0', onAccent: '#FFFFFF', accentText: '#4E3589', soft: '#F1ECFA', soft2: '#FAF8FD', line: '#E6DFF2', text: '#221A33', body: '#3F3852', muted: '#716A80',
  },
  paper: {
    page: '#F7F3EF', ink: '#FFF6F0', ink2: '#FBE9DE', onInk: '#2B1B12', onInk2: '#7D6354', brand: '#C2532B', onBrand: '#FFFFFF',
    accent: '#C2532B', onAccent: '#FFFFFF', accentText: '#9A3E1E', soft: '#FBEFE8', soft2: '#FDF9F6', line: '#EFE3DA', text: '#2A211C', body: '#4A3F38', muted: '#857468',
  },
  graphite: {
    page: '#EEF0F3', ink: '#1F2630', ink2: '#334050', onInk: '#FFFFFF', onInk2: '#C3CBD5', brand: '#2DD4BF', onBrand: '#062C28',
    accent: '#0F9488', onAccent: '#FFFFFF', accentText: '#0B7068', soft: '#E7F6F4', soft2: '#F6F8F9', line: '#E1E5EA', text: '#18202A', body: '#38434F', muted: '#667180',
  },
};
// Colours with a meaning: the same in every theme.
const TONES = { good: '#15803D', bad: '#C2410C', warn: '#B45309' };
const THEME_NAMES = { forest: 'Forest', midnight: 'Midnight', ocean: 'Ocean', plum: 'Plum', paper: 'Paper', graphite: 'Graphite' };

const E = (name) => `%%E:${name}%%`;
function paintEmail(html, theme = DEFAULT_THEME) {
  const id = normalizeTheme(theme);
  const p = EMAIL_PALETTES[id] || EMAIL_PALETTES[DEFAULT_THEME];
  return String(html || '')
    .replace(/%%E:([a-zA-Z0-9]+)%%/g, (m, name) => p[name] || m)
    .replace(/%%THEME_ID%%/g, id)
    .replace(/%%THEME_NAME%%/g, THEME_NAMES[id] || 'Forest');
}

// The theme of the account that owns the address. Any failure (no database in a script, no account)
// falls back to Forest: an email is never held back by its colours.
async function resolveEmailTheme(to) {
  try {
    const { getUserThemeByEmail } = require('../db/user-theme');
    return await getUserThemeByEmail(Array.isArray(to) ? to[0] : to);
  } catch (_err) {
    return DEFAULT_THEME;
  }
}

async function sendMail({ to, subject, html, layout, replyTo, theme }) {
  const transport = getTransport();
  if (!transport) return { sent: false, reason: 'email_not_configured' };
  const themeId = normalizeTheme(theme || await resolveEmailTheme(to));
  const finalHtml = layout ? renderEmailLayout(layout, themeId) : paintEmail(html, themeId);
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER;
  await transport.sendMail({
    from: `"${EMAIL_FROM_NAME}" <${fromAddress}>`,
    sender: fromAddress,
    to,
    replyTo,
    subject,
    html: finalHtml,
    text: htmlToText(finalHtml),
  });
  return { sent: true, theme: themeId };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/%/g, '&#37;'); // user text can never form a %%E:…%% colour token
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<div[^>]*data-preheader[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/td>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#37;/gi, '%')
    .replace(/&middot;/gi, '·')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// ── Building blocks ─────────────────────────────────────────────────────────────────────────────
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function para(html, { muted = false, last = false } = {}) {
  return `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:${muted ? 13 : 15}px;line-height:1.65;color:${muted ? E('muted') : E('body')};">${html}</p>`;
}

function featurePills(items) {
  return items.map((item) => `<span style="display:inline-block;margin:0 6px 8px 0;padding:6px 12px;border-radius:999px;background:${E('soft')};color:${E('accentText')};font-size:12px;font-weight:700;line-height:1.3;">${escapeHtml(item)}</span>`).join('');
}

// Label / value rows: label on the left, value on the right, a hairline between rows.
function detailRows(rows) {
  return rows.map(({ label, value }, i) => `
    <tr>
      <td style="padding:11px 16px;${i ? `border-top:1px solid ${E('line')};` : ''}font-size:13px;color:${E('muted')};vertical-align:top;">${escapeHtml(label)}</td>
      <td align="right" style="padding:11px 16px;${i ? `border-top:1px solid ${E('line')};` : ''}font-size:14px;font-weight:700;color:${E('text')};text-align:right;vertical-align:top;">${value}</td>
    </tr>`).join('');
}

function renderSummaryTable(rows = [], { title = '' } = {}) {
  if (!rows.length) return '';
  return `
    ${title ? `<div style="margin:22px 0 8px;font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${E('muted')};">${escapeHtml(title)}</div>` : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;border-spacing:0;background:${E('soft2')};border:1px solid ${E('line')};border-radius:14px;margin-top:${title ? 0 : 18}px;">
      ${detailRows(rows)}
    </table>`;
}

// Up to three headline numbers side by side. tone: 'good' | 'bad' | 'warn' | undefined (theme accent).
function statCards(cards = []) {
  const list = cards.filter(Boolean).slice(0, 3);
  if (!list.length) return '';
  const width = Math.floor(100 / list.length);
  const cells = list.map((c, i) => {
    const color = TONES[c.tone] || E('accentText');
    return `<td width="${width}%" valign="top" style="padding:0 ${i < list.length - 1 ? 8 : 0}px 0 0;">
      <div style="background:${E('soft2')};border:1px solid ${E('line')};border-top:3px solid ${TONES[c.tone] || E('accent')};border-radius:12px;padding:12px 14px;">
        <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${E('muted')};">${escapeHtml(c.label)}</div>
        <div style="margin-top:6px;font-size:19px;line-height:1.2;font-weight:800;color:${color};word-break:break-word;">${escapeHtml(c.value)}</div>
        ${c.hint ? `<div style="margin-top:4px;font-size:11px;color:${E('muted')};">${escapeHtml(c.hint)}</div>` : ''}
      </div>
    </td>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:4px 0 18px;"><tr>${cells}</tr></table>`;
}

function infoBox(label, innerHtml) {
  return `<div style="margin-top:18px;padding:16px 18px;border-radius:14px;background:${E('soft2')};border:1px solid ${E('line')};border-left:4px solid ${E('accent')};">
    <div style="font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${E('accentText')};margin-bottom:6px;">${escapeHtml(label)}</div>
    <div style="font-size:14px;line-height:1.7;color:${E('body')};">${innerHtml}</div>
  </div>`;
}

function linkBox(url, label = 'If the button does not work, copy this link into your browser:') {
  return `${para(escapeHtml(label), { muted: true })}
    <div style="margin-top:-8px;padding:12px 14px;border-radius:12px;background:${E('soft2')};border:1px dashed ${E('line')};word-break:break-all;font-size:12px;line-height:1.6;color:${E('accentText')};">${escapeHtml(url)}</div>`;
}

function codeBox(code, hint) {
  const spaced = escapeHtml(String(code || '')).split('').join('&#8202;');
  return `<div style="margin:0 0 20px;padding:20px;border-radius:16px;background:${E('soft')};border:1px solid ${E('line')};text-align:center;">
    <div style="font-size:11px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${E('muted')};margin-bottom:8px;">Your code</div>
    <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;font-size:34px;font-weight:800;letter-spacing:6px;color:${E('accentText')};">${spaced}</div>
    ${hint ? `<div style="margin-top:8px;font-size:12px;color:${E('muted')};">${escapeHtml(hint)}</div>` : ''}
  </div>`;
}

// ── Layout ──────────────────────────────────────────────────────────────────────────────────────
function renderEmailLayout({
  preheader = '',
  eyebrow = 'Expense Lite AI',
  title,
  intro,
  bodyHtml = '',
  actionLabel = '',
  actionHref = '',
  secondaryHtml = '',
  featureIntro = '',
  featureItems = [],
  audience = 'user', // 'user' (an account holder), 'admin' or 'guest' (no account yet): sets the footer line
}, theme = DEFAULT_THEME) {
  const actionBlock = actionLabel && actionHref
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 6px;border-collapse:separate;">
         <tr><td bgcolor="${E('accent')}" style="border-radius:12px;background:${E('accent')};">
           <a href="${escapeHtml(actionHref)}" style="display:inline-block;padding:13px 24px;border-radius:12px;font-family:${FONT};font-size:14px;font-weight:800;color:${E('onAccent')};text-decoration:none;">${escapeHtml(actionLabel)} &rarr;</a>
         </td></tr>
       </table>`
    : '';

  const featuresBlock = featureItems.length
    ? `<tr><td style="padding:0 32px 26px;">
         <div style="padding-top:20px;border-top:1px solid ${E('line')};">
           <div style="font-size:11px;font-weight:800;color:${E('muted')};margin-bottom:10px;letter-spacing:0.08em;text-transform:uppercase;">In the app</div>
           ${featureIntro ? `<p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:${E('body')};">${escapeHtml(featureIntro)}</p>` : ''}
           <div>${featurePills(featureItems)}</div>
         </div>
       </td></tr>`
    : '';

  const footerLine = audience === 'admin'
    ? 'Admin notification from Expense Lite AI.'
    : audience === 'guest'
      ? 'You received this because someone used Expense Lite AI with your email address.'
      : 'You received this because you have an Expense Lite AI account. Colours follow your %%THEME_NAME%% theme.';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
  <style>
    @media (max-width: 620px) {
      .em-pad { padding-left: 20px !important; padding-right: 20px !important; }
      .em-title { font-size: 23px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${E('page')};font-family:${FONT};color:${E('text')};-webkit-text-size-adjust:100%;">
  <div data-preheader style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader || intro || title)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${E('page')}" style="background:${E('page')};">
    <tr>
      <td align="center" style="padding:28px 12px 36px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
          <!-- brand -->
          <tr>
            <td style="padding:0 4px 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
                <td valign="middle" style="width:40px;"><img src="${escapeHtml(APP_BASE_URL)}/email/logo-%%THEME_ID%%.png" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:9px;"></td>
                <td valign="middle" style="padding-left:10px;">
                  <div style="font-size:15px;font-weight:800;color:${E('text')};letter-spacing:-0.01em;">Expense Lite AI</div>
                  <div style="font-size:10px;font-weight:700;letter-spacing:0.12em;color:${E('muted')};">TRACK &middot; PLAN &middot; ASK AI</div>
                </td>
              </tr></table>
            </td>
          </tr>
          <!-- card -->
          <tr>
            <td style="background:#FFFFFF;border:1px solid ${E('line')};border-radius:20px;overflow:hidden;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td class="em-pad" bgcolor="${E('ink')}" style="background:${E('ink')};background-image:linear-gradient(135deg,${E('ink')} 0%,${E('ink2')} 100%);border-radius:20px 20px 0 0;padding:30px 32px 26px;">
                    <div style="font-size:11px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${E('brand')};margin-bottom:10px;">${escapeHtml(eyebrow)}</div>
                    <div class="em-title" style="font-size:27px;line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:${E('onInk')};margin:0 0 10px;">${escapeHtml(title)}</div>
                    <div style="font-size:15px;line-height:1.65;color:${E('onInk2')};">${escapeHtml(intro)}</div>
                  </td>
                </tr>
                <tr><td style="height:4px;line-height:4px;font-size:0;background:${E('brand')};">&nbsp;</td></tr>
                <tr>
                  <td class="em-pad" style="padding:28px 32px 26px;">
                    <div style="font-size:15px;line-height:1.65;color:${E('body')};">${bodyHtml}</div>
                    ${actionBlock}
                    ${secondaryHtml}
                  </td>
                </tr>
                ${featuresBlock}
              </table>
            </td>
          </tr>
          <!-- footer -->
          <tr>
            <td style="padding:18px 12px 0;text-align:center;font-size:12px;line-height:1.7;color:${E('muted')};">
              <a href="${escapeHtml(APP_BASE_URL)}/" style="color:${E('accentText')};font-weight:700;text-decoration:none;">Open Expense Lite AI</a>
              &nbsp;&middot;&nbsp;
              <a href="${escapeHtml(APP_BASE_URL)}/contact" style="color:${E('accentText')};font-weight:700;text-decoration:none;">Help</a>
              <div style="margin-top:6px;">Expenses, planner, EMIs, cards, split and AI lookup in one place.</div>
              <div>${footerLine}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  return paintEmail(html, theme);
}

function money(amount, currencyCode, localeCode) { return formatCurrency(amount, currencyCode, localeCode); }

// ── Emails ──────────────────────────────────────────────────────────────────────────────────────
async function sendPasswordResetEmail({ to, name, resetLink, resetCode }) {
  return sendMail({
    to,
    subject: 'Reset your Expense Lite AI password',
    layout: {
      preheader: 'Your password reset code is inside. It expires in 10 minutes.',
      eyebrow: 'Password reset',
      title: 'Reset your password',
      intro: `Hi ${name || 'there'}, we received a request to reset your Expense Lite AI password.`,
      bodyHtml: `
        ${para('Enter this one-time code to set a new password:')}
        ${codeBox(resetCode || '', 'Expires in 10 minutes')}
        ${para('Or open the secure reset page:', { last: true })}
      `,
      actionLabel: 'Reset password',
      actionHref: resetLink,
      secondaryHtml: `
        <div style="margin-top:18px;">${linkBox(resetLink)}</div>
        ${infoBox('Did not ask for this?', 'You can ignore this email. Your password stays the same until the code is used.')}
      `,
    },
  });
}

async function sendWelcomeEmail({ to, name }) {
  if (!isWelcomeEmailEnabled()) return { sent: false, reason: 'welcome_email_disabled' };
  return sendMail({
    to,
    subject: 'Your Expense Lite AI account is ready',
    layout: {
      preheader: 'Your account was created. Here is how to get started.',
      eyebrow: 'Welcome',
      title: 'Your account is ready',
      intro: `Welcome ${name || 'there'}! Your Expense Lite AI account has been created.`,
      bodyHtml: `
        ${para('Three quick things to get the most out of it:')}
        ${renderSummaryTable([
          { label: '1. Add your bank accounts', value: 'See balances at a glance' },
          { label: '2. Log today’s expenses', value: 'By text, voice or bill photo' },
          { label: '3. Open the Planner', value: 'Know what is due this month' },
        ])}
        ${para('If you did not create this account, reply to this email and we will help.', { muted: true, last: true }).replace('margin:0 0 0px', 'margin:18px 0 0')}
      `,
      actionLabel: 'Log in to Expense Lite AI',
      actionHref: `${APP_BASE_URL}/login`,
      featureItems: ['Expense tracking', 'Monthly planner', 'EMIs & cards', 'Live Split', 'AI lookup'],
    },
  });
}

async function sendAdminNewUserEmail({ user }) {
  return sendMail({
    to: ADMIN_EMAIL,
    replyTo: user.email || undefined,
    subject: `New user joined: ${user.display_name || user.username}`,
    layout: {
      preheader: 'A new user has signed up for Expense Lite AI.',
      eyebrow: 'Admin alert',
      title: 'A new user just joined',
      intro: 'Someone created a new account in Expense Lite AI.',
      audience: 'admin',
      bodyHtml: renderSummaryTable([
        { label: 'Name', value: escapeHtml(user.display_name) },
        { label: 'Username', value: escapeHtml(user.username) },
        { label: 'Email', value: escapeHtml(user.email) },
      ]).replace('margin-top:18px', 'margin-top:0'),
      secondaryHtml: `<div style="margin-top:16px;">${para('Review plans, subscriptions and access from the Admin panel.', { muted: true, last: true })}</div>`,
      actionLabel: 'Open Admin panel',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendPhoneLoginHelpEmail({ phone, email, name, note }) {
  return sendMail({
    to: ADMIN_EMAIL,
    replyTo: email || undefined,
    subject: `Phone login help request${name ? `: ${name}` : ''}`,
    layout: {
      preheader: 'A user who signs in with a phone number needs help with their password.',
      eyebrow: 'Support request',
      title: 'Phone login help requested',
      intro: 'A user normally logs in with a phone number and needs their email linked or password recovery enabled.',
      audience: 'admin',
      bodyHtml: renderSummaryTable([
        { label: 'Name', value: escapeHtml(name || '-') },
        { label: 'Phone', value: escapeHtml(phone || '-') },
        { label: 'Email', value: escapeHtml(email || '-') },
      ]).replace('margin-top:18px', 'margin-top:0') + infoBox('Note', `<div style="white-space:pre-wrap">${escapeHtml(note || '-')}</div>`),
      secondaryHtml: `<div style="margin-top:16px;">${para('Reply to this email to continue with the user.', { muted: true, last: true })}</div>`,
    },
  });
}

async function sendVideoSeasonAccessRequestEmail({
  requesterName = '',
  requesterEmail = '',
  requesterMobile = '',
  seriesTitle = '',
  seasonLabel = '',
}) {
  return sendMail({
    to: ADMIN_EMAIL,
    replyTo: requesterEmail || undefined,
    subject: `Video paid season access request: ${seriesTitle || 'Series'}${seasonLabel ? ` - ${seasonLabel}` : ''}`,
    layout: {
      preheader: 'A user requested access to a paid video season.',
      eyebrow: 'Video access',
      title: 'Paid season access requested',
      intro: `${requesterName || 'A user'} requested access to a paid season in the video library.`,
      audience: 'admin',
      bodyHtml: `
        ${renderSummaryTable([
          { label: 'Requester', value: escapeHtml(requesterName || '-') },
          { label: 'Email', value: escapeHtml(requesterEmail || '-') },
          { label: 'Mobile', value: escapeHtml(requesterMobile || '-') },
          { label: 'Series', value: escapeHtml(seriesTitle || '-') },
          { label: 'Season', value: escapeHtml(seasonLabel || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('Contact the user with payment details, or unlock the season from Video Settings.', { last: true })}</div>
      `,
      actionLabel: 'Open Expense Lite AI',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendContactEmail({ name, email, subject, message }) {
  return sendMail({
    to: ADMIN_EMAIL,
    replyTo: email,
    subject: `Contact form: ${subject}`,
    layout: {
      preheader: `New contact message from ${name}.`,
      eyebrow: 'Contact form',
      title: subject,
      intro: 'A new message was sent from the Expense Lite AI contact page.',
      audience: 'admin',
      bodyHtml: renderSummaryTable([
        { label: 'Name', value: escapeHtml(name) },
        { label: 'Email', value: escapeHtml(email) },
        { label: 'Subject', value: escapeHtml(subject) },
      ]).replace('margin-top:18px', 'margin-top:0') + infoBox('Message', `<div style="white-space:pre-wrap">${escapeHtml(message)}</div>`),
      secondaryHtml: `<div style="margin-top:16px;">${para('Reply to this email to answer the user directly.', { muted: true, last: true })}</div>`,
    },
  });
}

async function sendContactAckEmail({ to, name, subject }) {
  return sendMail({
    to,
    subject: 'We received your message',
    layout: {
      preheader: 'Thanks for contacting Expense Lite AI. We have your message.',
      eyebrow: 'Support',
      title: 'Thanks for reaching out',
      intro: `Hi ${name || 'there'}, we received your message and our team will get back to you.`,
      audience: 'guest',
      bodyHtml: `
        ${infoBox('Your subject', `<b style="color:${E('text')};">${escapeHtml(subject)}</b>`).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('We usually reply within 1 to 3 business days. Replying in this same thread helps us answer faster.', { last: true })}</div>
      `,
      featureIntro: 'While you wait, Expense Lite AI keeps you on top of:',
      featureItems: ['Expenses', 'Loans & EMIs', 'Monthly planner', 'Reports & AI lookup'],
    },
  });
}

function formatCurrency(amount, currencyCode = 'INR', localeCode = 'en-IN') {
  const value = Number(amount || 0);
  try {
    return new Intl.NumberFormat(localeCode || 'en-IN', {
      style: 'currency',
      currency: currencyCode || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch (_err) {
    return `${currencyCode || 'INR'} ${value.toFixed(2)}`;
  }
}

function formatDate(value, localeCode = 'en-IN') {
  if (!value) return '-';
  const raw = String(value).trim();
  const date = raw.includes('T') ? new Date(raw) : new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  try {
    return new Intl.DateTimeFormat(localeCode || 'en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch (_err) {
    return raw;
  }
}

async function sendSplitSharedEmail({ to, ownerName, recipientName, sessionTitle, divideDate, totalAmount, yourShare, itemCount, currencyCode, localeCode }) {
  return sendMail({
    to,
    subject: `${ownerName || 'A friend'} shared a split expense with you`,
    layout: {
      preheader: `Your share: ${money(yourShare, currencyCode, localeCode)}.`,
      eyebrow: 'Split expenses',
      title: 'A split was shared with you',
      intro: `Hi ${recipientName || 'there'}, ${ownerName || 'someone'} shared the split "${sessionTitle || 'Split expense'}" with you.`,
      bodyHtml: `
        ${statCards([
          { label: 'Your share', value: money(yourShare, currencyCode, localeCode) },
          { label: 'Total', value: money(totalAmount, currencyCode, localeCode) },
          { label: 'Items', value: String(itemCount || 0) },
        ])}
        ${renderSummaryTable([
          { label: 'Session', value: escapeHtml(sessionTitle || 'Split expense') },
          { label: 'Date', value: escapeHtml(formatDate(divideDate, localeCode)) },
          { label: 'Shared by', value: escapeHtml(ownerName || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('Open Split to see the full breakdown and who paid what.', { last: true })}</div>
      `,
      actionLabel: 'Open Split',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendTripLinkedEmail({ to, ownerName, recipientName, tripName, startDate, permission, currencyCode, localeCode }) {
  return sendMail({
    to,
    subject: `${ownerName || 'A friend'} added you to a trip`,
    layout: {
      preheader: `You were added to ${tripName || 'a trip'}.`,
      eyebrow: 'Trips',
      title: 'You were added to a trip',
      intro: `Hi ${recipientName || 'there'}, ${ownerName || 'someone'} added you to the trip "${tripName}".`,
      bodyHtml: `
        ${renderSummaryTable([
          { label: 'Trip', value: escapeHtml(tripName || '-') },
          { label: 'Starts', value: escapeHtml(formatDate(startDate, localeCode)) },
          { label: 'Your access', value: escapeHtml(permission === 'view' ? 'View only' : 'Can edit') },
          { label: 'Added by', value: escapeHtml(ownerName || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('The trip is in your app now: expenses, your share and the settlement as it builds up.', { last: true })}</div>
      `,
      actionLabel: 'Open Trips',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendTripFinalizedEmail({ to, recipientName, tripName, ownerName, summaryLines = [], currencyCode, localeCode }) {
  const rows = summaryLines.map((line) => ({
    label: line.label,
    value: escapeHtml(line.is_money ? formatCurrency(line.value, currencyCode, localeCode) : String(line.value)),
  }));
  return sendMail({
    to,
    subject: `Trip finalized: ${tripName}`,
    layout: {
      preheader: `The settlement for ${tripName} is ready.`,
      eyebrow: 'Trip finalized',
      title: 'Your trip settlement is ready',
      intro: `Hi ${recipientName || 'there'}, ${ownerName || 'someone'} finalized the trip "${tripName}".`,
      bodyHtml: `
        ${para('Here is a quick summary. The full breakdown is in the app.', { last: !rows.length })}
        ${renderSummaryTable(rows, { title: 'Settlement' })}
      `,
      actionLabel: 'Open trip',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendMonthlyPlannerSummaryEmail({ to, name, monthLabel, currentDue, projectedDue, bankBalance, spendable, afterAll, currencyCode, localeCode }) {
  const after = Number(afterAll || 0);
  return sendMail({
    to,
    subject: `${monthLabel} planner summary`,
    layout: {
      preheader: `Due this month: ${money(currentDue, currencyCode, localeCode)}. After all dues: ${money(afterAll, currencyCode, localeCode)}.`,
      eyebrow: 'Monthly planner',
      title: `${monthLabel} at a glance`,
      intro: `Hi ${name || 'there'}, here is where ${monthLabel} stands.`,
      bodyHtml: `
        ${statCards([
          { label: 'Due this month', value: money(currentDue, currencyCode, localeCode), tone: 'warn' },
          { label: 'Bank balance', value: money(bankBalance, currencyCode, localeCode) },
          { label: 'After all dues', value: money(afterAll, currencyCode, localeCode), tone: after < 0 ? 'bad' : 'good' },
        ])}
        ${renderSummaryTable([
          { label: 'Current due', value: escapeHtml(money(currentDue, currencyCode, localeCode)) },
          { label: 'Projected due', value: escapeHtml(money(projectedDue, currencyCode, localeCode)) },
          { label: 'Bank balance', value: escapeHtml(money(bankBalance, currencyCode, localeCode)) },
          { label: 'Spendable', value: escapeHtml(money(spendable, currencyCode, localeCode)) },
          { label: 'After all dues', value: `<span style="color:${after < 0 ? TONES.bad : TONES.good};">${escapeHtml(money(afterAll, currencyCode, localeCode))}</span>` },
        ], { title: 'Details' })}
        ${after < 0 ? infoBox('Heads up', 'Your dues are more than your bank balance this month. Open the Planner to see what is due first.') : ''}
      `,
      actionLabel: 'Open Planner',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendTrackerMonthSummaryEmail({ to, name, trackerName, monthLabel, totalAmount, totalQty, autoDays, editedDays, expenseMonthLabel, currencyCode, localeCode }) {
  return sendMail({
    to,
    subject: `${trackerName} summary for ${monthLabel}`,
    layout: {
      preheader: `${trackerName}: ${money(totalAmount, currencyCode, localeCode)} in ${monthLabel}.`,
      eyebrow: 'Daily tracker',
      title: `${trackerName} · ${monthLabel}`,
      intro: `Hi ${name || 'there'}, here is your ${trackerName} summary for ${monthLabel}.`,
      bodyHtml: `
        ${statCards([
          { label: 'Total', value: money(totalAmount, currencyCode, localeCode) },
          { label: 'Quantity', value: String(totalQty || 0) },
          { label: 'Edited days', value: String(editedDays || 0), hint: `${autoDays || 0} auto-filled` },
        ])}
        ${renderSummaryTable([
          { label: 'Tracker month', value: escapeHtml(monthLabel) },
          { label: 'Auto-filled days', value: escapeHtml(String(autoDays || 0)) },
          { label: 'Edited days', value: escapeHtml(String(editedDays || 0)) },
          { label: 'Applied to', value: escapeHtml(expenseMonthLabel || 'Planner / expenses, per your settings') },
        ]).replace('margin-top:18px', 'margin-top:0')}
      `,
      actionLabel: 'Open Tracker',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendRecurringAppliedEmail({ to, name, monthLabel, entries = [], currencyCode, localeCode }) {
  const total = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  return sendMail({
    to,
    subject: `Recurring amounts applied for ${monthLabel}`,
    layout: {
      preheader: `${entries.length} recurring amount${entries.length === 1 ? '' : 's'} added for ${monthLabel}.`,
      eyebrow: 'Recurring',
      title: `Recurring amounts added for ${monthLabel}`,
      intro: `Hi ${name || 'there'}, these recurring amounts were added for ${monthLabel}.`,
      bodyHtml: `
        ${statCards([
          { label: 'Entries', value: String(entries.length) },
          { label: 'Total', value: money(total, currencyCode, localeCode) },
        ])}
        ${renderSummaryTable(entries.map((entry) => ({
          label: entry.label,
          value: escapeHtml(money(entry.amount, currencyCode, localeCode)),
        })), { title: 'Added' })}
      `,
      actionLabel: 'Open Recurring',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendTrackerExpenseAppliedEmail({ to, name, trackerName, sourceMonthLabel, expenseMonthLabel, amount, currencyCode, localeCode }) {
  return sendMail({
    to,
    subject: `${trackerName} added to expenses`,
    layout: {
      preheader: `${trackerName}: ${money(amount, currencyCode, localeCode)} added to ${expenseMonthLabel}.`,
      eyebrow: 'Daily tracker',
      title: 'Tracker total added to expenses',
      intro: `Hi ${name || 'there'}, your ${trackerName} total was added to expenses.`,
      bodyHtml: `
        ${statCards([{ label: 'Amount added', value: money(amount, currencyCode, localeCode) }])}
        ${renderSummaryTable([
          { label: 'Tracker', value: escapeHtml(trackerName) },
          { label: 'From', value: escapeHtml(sourceMonthLabel) },
          { label: 'Added to', value: escapeHtml(expenseMonthLabel) },
        ]).replace('margin-top:18px', 'margin-top:0')}
      `,
      actionLabel: 'Open Expenses',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendLiveSplitInviteEmail({ to, inviterName, inviteLink }) {
  const link = inviteLink || `${APP_BASE_URL}/register`;
  return sendMail({
    to,
    subject: `${inviterName || 'A friend'} invited you to Live Split`,
    layout: {
      preheader: `${inviterName || 'A friend'} wants to split expenses with you on Expense Lite AI.`,
      eyebrow: 'Live Split invite',
      title: 'You are invited to Live Split',
      intro: `${inviterName || 'A friend'} invited you to split expenses together on Expense Lite AI.`,
      audience: 'guest',
      bodyHtml: `
        ${renderSummaryTable([
          { label: 'Add shared expenses', value: 'Both of you see them live' },
          { label: 'Balances', value: 'Always up to date' },
          { label: 'Settle up', value: 'Record payments in one tap' },
        ]).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('Create your free account, or sign in, to see your shared balance.', { last: true })}</div>
      `,
      actionLabel: 'Accept invite',
      actionHref: link,
      secondaryHtml: `<div style="margin-top:18px;">${linkBox(link)}</div>`,
    },
  });
}

async function sendLiveSplitTripCreatedEmail({ to, ownerName, recipientName, tripName, startDate, endDate, currencyCode = 'INR', localeCode = 'en-IN' }) {
  return sendMail({
    to,
    subject: `${ownerName || 'A friend'} created a Live Split trip with you`,
    layout: {
      preheader: `${ownerName || 'A friend'} added you to ${tripName || 'a trip'} in Live Split.`,
      eyebrow: 'Live Split trip',
      title: 'You were added to a trip',
      intro: `Hi ${recipientName || 'there'}, ${ownerName || 'someone'} created the trip "${tripName || 'Trip'}" with you.`,
      bodyHtml: `
        ${renderSummaryTable([
          { label: 'Trip', value: escapeHtml(tripName || '-') },
          { label: 'Starts', value: escapeHtml(formatDate(startDate, localeCode)) },
          { label: 'Ends', value: escapeHtml(formatDate(endDate || startDate, localeCode)) },
          { label: 'Created by', value: escapeHtml(ownerName || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        <div style="margin-top:18px;">${para('Open Live Split to add expenses and see each member’s share.', { last: true })}</div>
      `,
      actionLabel: 'Open Live Split',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendLiveSplitMonthlySummaryEmail({ to, name, month, oweToMe = 0, iOwe = 0, net = 0, topRows = [], currencyCode = 'INR', localeCode = 'en-IN' }) {
  const [year, mon] = String(month || '').split('-').map(Number);
  const monthDate = year && mon ? new Date(year, mon - 1, 1) : new Date();
  const monthLabel = monthDate.toLocaleDateString(localeCode || 'en-IN', { month: 'long', year: 'numeric' });
  const rows = (topRows || []).filter((row) => Math.abs(Number(row?.amount || 0)) > 0.004).slice(0, 5).map((row) => {
    const value = Number(row?.amount || 0);
    const amount = Number(Math.abs(value).toFixed(2));
    const status = value > 0 ? 'owes you' : value < 0 ? 'you owe' : 'settled';
    const color = value > 0 ? TONES.good : value < 0 ? TONES.bad : E('muted');
    return {
      label: `${String(row?.name || 'Friend')} · ${status}`,
      value: `<span style="color:${color};">${escapeHtml(formatCurrency(amount, row?.currency_code || currencyCode, localeCode))}</span>`,
    };
  });
  const netValue = Number(net || 0);
  return sendMail({
    to,
    subject: `${monthLabel} Live Split summary`,
    layout: {
      preheader: `Net balance: ${money(net, currencyCode, localeCode)}.`,
      eyebrow: 'Live Split',
      title: `${monthLabel} balances`,
      intro: `Hi ${name || 'there'}, here is where your Live Split balances stand.`,
      bodyHtml: `
        ${statCards([
          { label: 'Owed to you', value: money(oweToMe, currencyCode, localeCode), tone: 'good' },
          { label: 'You owe', value: money(iOwe, currencyCode, localeCode), tone: 'bad' },
          { label: 'Net', value: money(net, currencyCode, localeCode), tone: netValue < 0 ? 'bad' : netValue > 0 ? 'good' : undefined },
        ])}
        ${renderSummaryTable(rows, { title: 'Top balances' })}
      `,
      actionLabel: 'Open Live Split',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendFixedDepositReminderEmail({
  to,
  name,
  personName,
  bankName,
  fdNumber,
  maturityDate,
  amountDeposited = 0,
  maturityAmount = 0,
  interestAmount = 0,
  daysUntilMaturity = 0,
  currencyCode = 'INR',
  localeCode = 'en-IN',
}) {
  const titleText = daysUntilMaturity > 1
    ? `matures in ${daysUntilMaturity} days`
    : daysUntilMaturity === 1
      ? 'matures tomorrow'
      : 'matures today';
  const whenLabel = daysUntilMaturity > 1 ? `${daysUntilMaturity} days` : daysUntilMaturity === 1 ? 'Tomorrow' : 'Today';
  return sendMail({
    to,
    subject: `${bankName || 'FD'} maturity reminder`,
    layout: {
      preheader: `Your fixed deposit ${fdNumber || ''} ${titleText}.`,
      eyebrow: 'Fixed deposit',
      title: `Your FD ${titleText}`,
      intro: `Hi ${name || 'there'}, the ${bankName || ''} fixed deposit for ${personName || 'you'} ${titleText}.`.replace(/\s+/g, ' '),
      bodyHtml: `
        ${statCards([
          { label: 'Matures', value: whenLabel, hint: maturityDate || '', tone: 'warn' },
          { label: 'Maturity amount', value: money(maturityAmount, currencyCode, localeCode) },
          { label: 'Interest', value: money(interestAmount, currencyCode, localeCode), tone: 'good' },
        ])}
        ${renderSummaryTable([
          { label: 'Person', value: escapeHtml(personName || '-') },
          { label: 'Bank', value: escapeHtml(bankName || '-') },
          { label: 'FD number', value: escapeHtml(fdNumber || '-') },
          { label: 'Maturity date', value: escapeHtml(maturityDate || '-') },
          { label: 'Deposited', value: escapeHtml(money(amountDeposited, currencyCode, localeCode)) },
        ]).replace('margin-top:18px', 'margin-top:0')}
      `,
      actionLabel: 'Open Trackers',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendTenantPaymentRequestEmail({
  to,
  ownerName,
  tenantName,
  buildingName,
  roomLabel,
  floorLabel,
  invoiceMonth,
  dueDate,
  requestedAmount = 0,
  totalAmount = 0,
  tenantNote = '',
  currencyCode = 'INR',
  localeCode = 'en-IN',
}) {
  if (!to) return { sent: false, reason: 'missing_email' };
  const roomText = [roomLabel, floorLabel].filter(Boolean).join(' - ') || '-';
  return sendMail({
    to,
    subject: `Tenant marked invoice paid: ${tenantName || 'Tenant'}`,
    layout: {
      preheader: `${tenantName || 'A tenant'} says they paid ${money(requestedAmount, currencyCode, localeCode)}.`,
      eyebrow: 'Tenant payment',
      title: 'Tenant marked an invoice as paid',
      intro: `Hi ${ownerName || 'there'}, ${tenantName || 'your tenant'} sent a payment confirmation from the tenant portal.`,
      bodyHtml: `
        ${statCards([
          { label: 'Paid (as per tenant)', value: money(requestedAmount, currencyCode, localeCode), tone: 'good' },
          { label: 'Invoice total', value: money(totalAmount, currencyCode, localeCode) },
        ])}
        ${renderSummaryTable([
          { label: 'Tenant', value: escapeHtml(tenantName || '-') },
          { label: 'Building', value: escapeHtml(buildingName || '-') },
          { label: 'Room', value: escapeHtml(roomText) },
          { label: 'Invoice month', value: escapeHtml(invoiceMonth || '-') },
          { label: 'Due date', value: escapeHtml(dueDate || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        ${infoBox('Tenant note', `<div style="white-space:pre-wrap">${escapeHtml(tenantNote || 'No note provided')}</div>`)}
        <div style="margin-top:18px;">${para('Check that the money arrived, then approve or reject the request in Tenants › Invoices.', { last: true })}</div>
      `,
      actionLabel: 'Review in Tenants',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

async function sendSocietyPaymentRequestEmail({
  to,
  ownerName,
  memberName,
  societyName,
  unitLabel,
  propertyType,
  monthKey,
  requestedPaidOn,
  requestedAmount = 0,
  monthlyDue = 0,
  memberNote = '',
  currencyCode = 'INR',
  localeCode = 'en-IN',
}) {
  if (!to) return { sent: false, reason: 'missing_email' };
  const propertyText = String(propertyType || '').toLowerCase() === 'shop' ? 'Shop' : 'Home';
  return sendMail({
    to,
    subject: `Society payment approval request: ${memberName || 'Member'}`,
    layout: {
      preheader: `${memberName || 'A member'} says they paid ${money(requestedAmount, currencyCode, localeCode)}.`,
      eyebrow: 'Society payment',
      title: 'Member marked a monthly due as paid',
      intro: `Hi ${ownerName || 'there'}, ${memberName || 'a member'} sent a payment approval request from the society portal.`,
      bodyHtml: `
        ${statCards([
          { label: 'Paid (as per member)', value: money(requestedAmount, currencyCode, localeCode), tone: 'good' },
          { label: 'Monthly due', value: money(monthlyDue, currencyCode, localeCode) },
        ])}
        ${renderSummaryTable([
          { label: 'Member', value: escapeHtml(memberName || '-') },
          { label: 'Society', value: escapeHtml(societyName || '-') },
          { label: 'Unit', value: escapeHtml(`${unitLabel || '-'} · ${propertyText}`) },
          { label: 'Month', value: escapeHtml(monthKey || '-') },
          { label: 'Paid on', value: escapeHtml(requestedPaidOn || '-') },
        ]).replace('margin-top:18px', 'margin-top:0')}
        ${infoBox('Member note', `<div style="white-space:pre-wrap">${escapeHtml(memberNote || 'No note provided')}</div>`)}
        <div style="margin-top:18px;">${para('Check that the money arrived, then approve or reject the request in Societies.', { last: true })}</div>
      `,
      actionLabel: 'Review in Societies',
      actionHref: `${APP_BASE_URL}/`,
    },
  });
}

module.exports = {
  ADMIN_EMAIL,
  EMAIL_PALETTES,
  isEmailEnabled,
  isWelcomeEmailEnabled,
  renderEmailLayout,
  paintEmail,
  resolveEmailTheme,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  sendAdminNewUserEmail,
  sendPhoneLoginHelpEmail,
  sendVideoSeasonAccessRequestEmail,
  sendContactEmail,
  sendContactAckEmail,
  sendSplitSharedEmail,
  sendTripLinkedEmail,
  sendTripFinalizedEmail,
  sendMonthlyPlannerSummaryEmail,
  sendTrackerMonthSummaryEmail,
  sendRecurringAppliedEmail,
  sendTrackerExpenseAppliedEmail,
  sendFixedDepositReminderEmail,
  sendTenantPaymentRequestEmail,
  sendSocietyPaymentRequestEmail,
  sendLiveSplitInviteEmail,
  sendLiveSplitTripCreatedEmail,
  sendLiveSplitMonthlySummaryEmail,
};
