const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');

const filesToCheck = [
  'db/payment-manager-workbooks.js',
  'public/js/payment-manager-workbook-model.js',
  'public/js/payment-manager-workbooks.js',
  'db/emi-friend-split.js',
  'public/js/emi-friend-split-model.js',
  'public/js/emi-friend-split-ui.js',
  'public/js/emi-calculator-ui.js',
  'public/js/emi-tracker-ui.js',
  'public/js/friend-emi-ui.js',
  'public/js/planner-ui.js',
  'public/js/school-kids-ui.js',
  'public/js/tracker-ui.js',
  'public/js/habit-ui.js',
  'public/js/recurring-ui.js',
  'public/js/ai-lookup-ui.js',
  'public/js/notifications-ui.js',
  'public/js/admin-ui.js',
  'public/js/profile-ui.js',
  'public/js/dashboard-ui.js',
  'public/js/sidebar-ui.js',
  'public/js/reports-model.js',
  'public/js/reports-ui.js',
  'public/js/videos-ui.js',
  'public/js/categories-ui.js',
  'public/js/admin-push-notifications.js',
  'public/js/live-split-bulk-edit.js',
  'public/js/tenant-invoice-summary.js',
  'public/js/tenants.js',
  'db/postgres-tenants.js',
  'db/live-split-currency.js',
  'public/js/live-split-currency.js',
  'public/js/live-split-balances.js',
  'public/js/live-split.js',
  'utils/society-mobile-pdf.js',
  'utils/society-bank-details.js',
  'utils/society-whatsapp.js',
  'utils/whatsapp-cloud.js',
  'utils/whatsapp-templates.js',
  'utils/tenant-whatsapp.js',
  'utils/live-split-whatsapp.js',
  'public/js/society-reminders.js',
  'public/js/whatsapp-inbox.js',
  'utils/whatsapp-inbox.js',
  'routes/whatsapp-verification.js',
  'utils/shared-pdf-html.js',
  'public/js/trip-detail-model.js',
  'public/js/own-trip-detail.js',
  'public/js/own-trips-list.js',
  'public/js/trip-checklist-identity.js',
  'public/js/trip-expense-currency.js',
  'routes/trip-checklist.js',
  'db/trip-checklist.js',
  'utils/trip-checklist.js',
  'utils/trip-checklist-reminders.js',
  'public/js/trip-checklist.js',
  'server.js',
  'routes/auth.js',
  'routes/mobile-version.js',
  'routes/api.js',
  'routes/transaction-capture.js',
  'utils/transaction-capture.js',
  'utils/capture-email.js',
  'utils/capture-policy.js',
  'utils/capture-availability.js',
  'db/transaction-capture.js',
  'public/js/transaction-capture.js',
  'db/postgres-auth.js',
  'db/postgres-core.js',
  'db/postgres-ops.js',
  'db/postgres-billing.js',
  'db/postgres-finance.js',
  'public/js/app.js',
  'public/js/credit-cards.js',
  'public/js/pdf.js',
  'public/js/theme-colors.js',
  'public/js/theme-runtime.js',
  'db/user-theme.js',
  'scripts/build-themes.js',
];

const dirsToEnsure = [
  'data',
  'public/uploads/profile',
];

function checkFile(file) {
  const fullPath = path.join(root, file);
  const result = spawnSync(process.execPath, ['--check', fullPath], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function ensureDir(dir) {
  fs.mkdirSync(path.join(root, dir), { recursive: true });
}

console.log('Building Expense Lite AI...');

dirsToEnsure.forEach(ensureDir);
filesToCheck.forEach(checkFile);

// Theme stylesheets are generated from the app CSS: rebuild them so they never fall behind.
const themes = spawnSync(process.execPath, [path.join(root, 'scripts', 'build-themes.js')], { stdio: 'inherit' });
if (themes.status !== 0) process.exit(themes.status || 1);

console.log('Build complete.');
console.log('This project does not bundle frontend assets; the build step validates server/app files and prepares runtime folders.');
