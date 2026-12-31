// ============================================================
// Server — Express + Session + Postgres
// ============================================================
// Load .env if present
try { require('fs').readFileSync('.env','utf8').split('\n').forEach(l=>{const[k,...v]=l.split('=');if(k&&!k.startsWith('#')&&!process.env[k.trim()])process.env[k.trim()]=v.join('=').trim();}); } catch(_){}
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const path = require('path');
const { requireAuth } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const { assertPostgresConfigured, getDbProvider } = require('./db/provider');
const pgDb = require('./db/postgres-auth');
const pgCoreDb = require('./db/postgres-core');
const pgPetrolDb = require('./db/postgres-petrol');
const pgOpsDb = require('./db/postgres-ops');
const pgAdminNotificationsDb = require('./db/postgres-admin-notifications');
const { getPool } = require('./db/postgres');
const PgSession = require('connect-pg-simple')(session);
const { sendContactAckEmail, sendContactEmail, isEmailEnabled } = require('./utils/mailer');
const { sendMonthlySummaryEmailsForCurrentMonth, sendRecurringAppliedEmailForUser } = require('./utils/user-email-events');
const { runPushNotificationCycle } = require('./utils/user-push-events');
const { verifyRecaptcha } = require('./utils/recaptcha');
const {
  assertSecureRuntimeConfig,
  corsForApp,
  enforceSameOriginForSessionWrites,
  isProductionLike,
  publicContactRateLimiter,
  securityHeaders,
} = require('./middleware/security');

const app = express();
const PORT = process.env.PORT || 3000;
assertPostgresConfigured();
assertSecureRuntimeConfig();
app.disable('x-powered-by');
if (isProductionLike()) app.set('trust proxy', 1);

// Ensure data directory exists
const fs = require('fs');
if (!fs.existsSync('./data')) fs.mkdirSync('./data', { recursive: true });
if (!fs.existsSync('./public/uploads/profile')) fs.mkdirSync('./public/uploads/profile', { recursive: true });

// ─── CORS (for mobile app) ────────────────────────────────────
app.use(securityHeaders);
app.use(corsForApp);
// Meta verifies this callback without an Expense Lite session.
app.get('/api/whatsapp/webhook', require('./routes/whatsapp-verification'));
const societyWhatsApp = require('./utils/society-whatsapp');
const { requestTimeZoneMiddleware } = require('./utils/request-date');
app.post('/api/whatsapp/webhook', express.raw({type:'application/json', limit:'2mb', inflate:false}), societyWhatsApp.webhook);

// ─── Middleware ───────────────────────────────────────────────
app.use(express.json({ limit: '25mb' }));
// Remember the device time zone so "today" means the user's day (utils/request-date.js).
app.use(requestTimeZoneMiddleware);
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use(cookieParser());

const sessionStore = new PgSession({
  pool: getPool(),
  tableName: process.env.PGSESSION_TABLE || 'user_sessions',
  createTableIfMissing: true,
});

app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET || 'expense-manager-secret-change-in-production',
  proxy: isProductionLike(),
  resave: false,
  saveUninitialized: false,
  name: process.env.SESSION_COOKIE_NAME || 'expense_lite.sid',
  cookie: {
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    httpOnly: true,
    sameSite: 'lax',
    secure: isProductionLike() ? 'auto' : false,
  }
}));
app.use(enforceSameOriginForSessionWrites);

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Public plans API — no auth required
function getGoogleWebClientIdForRequest(req) {
  const hostname = String(req.hostname || '').trim().toLowerCase();
  const normalizedHostKey = hostname.replace(/[^a-z0-9]/gi, '_').replace(/^_+|_+$/g, '').toUpperCase();
  const hostSpecificKey = normalizedHostKey ? `GOOGLE_WEB_CLIENT_ID_${normalizedHostKey}` : '';
  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  return (
    (hostSpecificKey && process.env[hostSpecificKey]) ||
    (isLocalHost && process.env.GOOGLE_WEB_CLIENT_ID_LOCAL) ||
    (!isLocalHost && process.env.GOOGLE_WEB_CLIENT_ID_PROD) ||
    process.env.GOOGLE_WEB_CLIENT_ID ||
    ''
  );
}

app.get('/runtime-config.js', (_req, res) => {
  res.type('application/javascript');
  res.send(
    `window.__appRuntimeConfig = ${JSON.stringify({
      gaMeasurementId: process.env.GA_MEASUREMENT_ID || '',
      googleWebClientId: getGoogleWebClientIdForRequest(_req),
      androidPlayStoreUrl: process.env.ANDROID_PLAY_STORE_URL || 'https://play.google.com/store/apps/details?id=com.expenselyt.app',
      iosAppStoreUrl: process.env.IOS_APP_STORE_URL || '',
    })};`
  );
});

app.use(require('./routes/mobile-version'));

app.get('/api/public/plans', (req, res) => {
  Promise.resolve(pgDb.getPlans()).then((plans) => {
    res.json({ plans: plans.filter((p) => p.is_active) });
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

app.get('/api/public/stats', (req, res) => {
  Promise.resolve(pgCoreDb.getPublicSiteStats()).then((stats) => {
    res.json({ stats });
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

// Public share page — no auth required
app.get('/s/:token', (req, res) => {
  res.sendFile('share.html', { root: './views' });
});

app.get('/p/:token', (req, res) => {
  res.sendFile('petrol-share.html', { root: './views' });
});

app.get('/ti/:token', (req, res) => {
  res.sendFile('tenant-invoice-share.html', { root: './views' });
});

app.get('/tim/:token', (req, res) => {
  res.sendFile('tenant-invoice-month-share.html', { root: './views' });
});

app.get('/tenant-portal', (req, res, next) => {
  try {
    const templatePath = path.resolve(__dirname, 'views', 'tenant-portal.html');
    let html = fs.readFileSync(templatePath, 'utf8');
    const widgetConfig = {
      enabled: false,
      widgetId: '',
      tokenAuth: '',
    };
    const tenantPortalAssetVersion = 'tenant-portal-live-v6';
    html = html.replace(
      '/js/tenant-portal-live.js',
      `/js/tenant-portal-live.js?v=${encodeURIComponent(tenantPortalAssetVersion)}`
    );
    html = html.replace(
      `<script src="/js/tenant-portal-live.js?v=${encodeURIComponent(tenantPortalAssetVersion)}"></script>`,
      `  <script>window.__TENANT_PORTAL_MSG91__ = ${JSON.stringify(widgetConfig)};</script>\n  <script src="/js/tenant-portal-live.js?v=${encodeURIComponent(tenantPortalAssetVersion)}"></script>`
    );
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

app.get('/society-portal', (req, res, next) => {
  try {
    const templatePath = path.resolve(__dirname, 'views', 'society-portal.html');
    let html = fs.readFileSync(templatePath, 'utf8');
    const societyPortalAssetVersion = 'society-portal-v2';
    html = html.replace(
      '/js/society-portal.js',
      `/js/society-portal.js?v=${encodeURIComponent(societyPortalAssetVersion)}`
    );
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.type('html').send(html);
  } catch (err) {
    next(err);
  }
});

// Public share data API — no auth required
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    app: 'Expense Lite AI',
    db_provider: getDbProvider(),
    env: process.env.NODE_ENV || 'development',
    uptime_seconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.get('/privacy-policy', (req, res) => {
  res.sendFile('privacy.html', { root: './views' });
});

// Account and data deletion instructions (linked from the Meta app settings and app stores).
app.get('/delete-account', (req, res) => {
  res.sendFile('delete-account.html', { root: './views' });
});

app.get('/terms-and-conditions', (req, res) => {
  res.sendFile('terms.html', { root: './views' });
});

app.get('/contact', (req, res) => {
  const html = fs.readFileSync(path.join(__dirname, 'views', 'contact.html'), 'utf8')
    .replace(/__RECAPTCHA_SITE_KEY__/g, process.env.RECAPTCHA_SITE_KEY || '');
  res.send(html);
});

app.get('/api/public/share/:token', (req, res) => {
  Promise.resolve(pgCoreDb.getPublicShareData(req.params.token)).then((data) => {
    if (!data) return res.status(404).json({ error: 'Link not found or expired' });
    res.json(data);
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

app.get('/api/public/petrol-divide/:token', (req, res) => {
  Promise.resolve(pgPetrolDb.getPetrolDivideShareByToken(req.params.token)).then((data) => {
    if (!data) return res.status(404).json({ error: 'Link not found or expired' });
    res.json(data);
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

app.get('/api/public/tenant-invoice/:token', (req, res) => {
  Promise.resolve(require('./db/postgres-tenants').getPublicTenantInvoiceShareByToken(req.params.token)).then((data) => {
    if (!data) return res.status(404).json({ error: 'Link not found or expired' });
    res.json(data);
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

app.get('/api/public/tenant-invoice-month/:token', (req, res) => {
  Promise.resolve(require('./db/postgres-tenants').getPublicTenantInvoiceMonthShareByToken(req.params.token)).then((data) => {
    if (!data) return res.status(404).json({ error: 'Link not found or expired' });
    res.json(data);
  }).catch((err) => {
    res.status(500).json({ error: err.message });
  });
});

app.post('/api/public/contact', publicContactRateLimiter, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();
    const captchaToken = String(req.body?.captchaToken || '').trim();

    if (!name || !email || !subject || !message) {
      return res.status(400).json({ error: 'All fields are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }

    const captcha = await verifyRecaptcha(captchaToken, req.ip);
    if (captcha.enabled && !captcha.success) {
      return res.status(400).json({ error: 'Captcha verification failed. Please try again.' });
    }

    if (isEmailEnabled()) {
      await Promise.allSettled([
        sendContactEmail({ name, email, subject, message }),
        sendContactAckEmail({ to: email, name, subject }),
      ]);
    }

    res.json({ success: true, message: 'Your message has been sent successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Routes ──────────────────────────────────────────────────
app.use(authRoutes);
app.use('/api', apiRoutes);

// Landing page for guests, app for logged-in users
app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    return res.sendFile('app.html', { root: './views' });
  }
  res.sendFile('landing.html', { root: './views' });
});

// Trip invite — redirect to app with invite token
app.get('/t/:token', (req, res) => {
  if (req.session && req.session.userId) {
    return res.redirect(`/?invite=${req.params.token}`);
  }
  res.redirect(`/login?invite=${req.params.token}`);
});

// Global error handler — always return JSON for /api, HTML for pages
app.use((err, req, res, next) => {
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
  res.status(500).send('Internal Server Error');
});

// ─── Start ───────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
  ┌──────────────────────────────────────────┐
  │                                          │
  │   💰 Expense Lite AI is running!         │
  │                                          │
  │   Open: http://localhost:${PORT}             │
  │                                          │
  └──────────────────────────────────────────┘
  `);
});

async function runMonthlyEmailCycle() {
  if (!isEmailEnabled()) return;
  const now = new Date();
  if (now.getDate() !== 1) return;
  try {
    await sendMonthlySummaryEmailsForCurrentMonth();
  } catch (err) {
    console.error('[email] monthly summary cycle failed:', err?.message || err);
  }
}

async function runPushCycle() {
  try {
    await runPushNotificationCycle();
  } catch (err) {
    console.error('[push] notification cycle failed:', err?.message || err);
  }
}

async function runRecurringCycle() {
  try {
    const users = await pgDb.getAllUsers();
    for (const user of users || []) {
      const userId = Number(user?.id || 0);
      if (!userId || user?.deleted_at || user?.is_active === false) continue;
      try {
        const applied = await pgOpsDb.applyRecurringEntries(userId);
        if ((applied || []).length) {
          sendRecurringAppliedEmailForUser(userId, applied).catch(() => {});
        }
      } catch (err) {
        console.error(`[recurring] apply failed for user ${userId}:`, err?.message || err);
      }
    }
  } catch (err) {
    console.error('[recurring] cycle failed:', err?.message || err);
  }
}

setTimeout(() => {
  const packingReminders = () => require('./utils/trip-checklist-reminders').runTripChecklistReminders()
    .catch(err => console.error('[trip-packing]', err.message));
  packingReminders();
  const dispatchWhatsApp = () => societyWhatsApp.cycle().catch(() => console.error('[whatsapp] Queue processing failed'));
  dispatchWhatsApp();
  setInterval(dispatchWhatsApp, 10000);
  const dispatchTenantWhatsApp = () => require('./utils/tenant-whatsapp').cycle()
    .catch(() => console.error('[tenant-whatsapp] Queue processing failed'));
  dispatchTenantWhatsApp();
  setInterval(dispatchTenantWhatsApp, 10000);
  setInterval(packingReminders, 60 * 1000);
  const dailyReminders = () => require('./utils/daily-expense-reminders').runDailyExpenseReminders()
    .catch(err => console.error('[daily-reminder]', err.message));
  setInterval(dailyReminders, 60 * 1000);
  runMonthlyEmailCycle().catch(() => {});
  runPushCycle().catch(() => {});
  runRecurringCycle().catch(() => {});
  pgAdminNotificationsDb.processDueNotifications().catch(() => {});
  setInterval(() => {
    runMonthlyEmailCycle().catch(() => {});
    runPushCycle().catch(() => {});
    runRecurringCycle().catch(() => {});
    pgAdminNotificationsDb.processDueNotifications().catch(() => {});
  }, 60 * 60 * 1000);
  setInterval(() => {
    pgAdminNotificationsDb.processDueNotifications().catch(() => {});
  }, 60 * 1000);
}, 10 * 1000);
