# Society WhatsApp Cloud API

Use **Societies → Overview → WhatsApp reminders → Cloud API** on the website or mobile app, with a single month selected. The existing manual WhatsApp flow remains available. Manual reminders and API attempts have separate histories.

## Production setup

1. In WhatsApp Manager confirm both templates are approved. Check the actual language code, body variable order and the dynamic website button at index 0. The expected button URL is `https://expenselyt.com/society-portal?phone={{1}}`. The last ten digits prefill the portal, which retains its existing login checks. This puts the recipient's number in the URL and potentially browser history. Avoid logging URL query strings, including webhook verification requests.
2. Revoke any access tokens exposed in screenshots and generate a replacement for the production sender with WhatsApp messaging access. Use the Meta app secret for webhook signatures. Keep these credentials on the server. The verify token is the separate secret shared with the Meta callback setup.
3. Deploy the backend and web assets. The Hostinger deploy script uses `/var/www/expense-lite-ai/shared/.env`. The local .env is excluded. Set the following keys there, replacing placeholders and leaving the integration disabled until ready. Restart the backend after editing configuration.

```dotenv
WHATSAPP_ENABLED=false
WHATSAPP_SOCIETY_IDS=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_GRAPH_VERSION=v25.0
WHATSAPP_TEMPLATE_LANGUAGE=en
WHATSAPP_PORTAL_BUTTON=true
# Tenant bills: building allowlist and approved tenant templates
WHATSAPP_BUILDING_IDS=
WHATSAPP_TENANT_TEMPLATES=tenant_monthly_invoice,tenant_payment_received,tenant_payment_reminder
WHATSAPP_TENANT_PORTAL_BUTTON=true
# Live Split reminders and I owe you messages
WHATSAPP_LIVE_SPLIT=false
```

4. Set WHATSAPP_SOCIETY_IDS to a comma-separated list of internal society IDs whose owners may send billable messages from this shared number. The ID is the numeric section of the society detail request `/api/societies/{id}`. Use the registered sender's Phone Number ID, separate from the messaging account ID. Set WHATSAPP_ENABLED=true and restart. The server creates the consent, settings and delivery tables on first use, so the PostgreSQL role must permit table creation.
5. In Meta, verify `https://expenselyt.com/api/whatsapp/webhook` and subscribe the production messaging account to the app and the messages field. Publish the app for production callbacks. GET handles the challenge. POST verifies the raw payload using the app secret and sender ID. The server handles delivery events and incoming STOP or UNSUBSCRIBE texts. Other inbound chat messages are ignored.
6. Install a new mobile build to see the Cloud API panel there. Test one consenting member before enabling scheduled or bulk delivery. Refresh the panel to see status updates.

## Template mapping

| Template | Ordered body variables |
| --- | --- |
| society_maintenance_reminder | Member name, society, unit, month, amount |
| society_payment_received | Member name, society, unit, month, amount, payment date |

Amounts use Indian grouping without a currency symbol. Include ₹ in the template. Both templates use the same language setting and button layout. If both omit the portal button, set WHATSAPP_PORTAL_BUTTON=false.

## Operational behavior

- Record consent only after the member agrees to reminders and receipts. Consent follows the member and selected Indian phone number. A STOP or UNSUBSCRIBE reply clears consent for that phone across all societies on this sender. Revoke consent manually for other opt-out requests.
- Monthly reminders default to off. Select day 1–28 for one current-month reminder per eligible member during the 10 am hour in India. The server must be running during that hour. Bulk and scheduled reminders skip members without consent, members with a payment or pending approval, manual send confirmations and previous API attempts.
- Automatic receipts default to off. They cover new positive contributions created after enabling receipts and recording consent, including portal approvals. They require a payment date. The scheduler checks the previous 24 hours for new entries. Edits to older payments do not trigger automatic receipts. Review them and use the individual receipt button when appropriate.
- The worker checks eligibility again before delivery. A queue entry is not proof of delivery. Accepted means Meta accepted the request. Sent, delivered, read and failed come from delivery notifications. A read event may never arrive. API history records the latest status of each attempt and any Meta error code. Unknown indicates an uncertain outcome. Check before explicitly resending, which may incur another charge. There is a one-minute wait between attempts. No automatic retry of ambiguous sends.
- To stop the worker set WHATSAPP_ENABLED=false and restart. Queued jobs persist. Review pending jobs before re-enabling. Disabling a schedule stops new automatic jobs.

## Offline tests

Run `node --test tests/whatsapp-templates.test.js tests/whatsapp-verification.test.js tests/society-whatsapp.test.js tests/tenant-whatsapp.test.js tests/live-split-whatsapp.test.js`, then run each UI test with node: `tests/society-dashboard-ui.cjs`, `tests/tenants-ui.cjs`, `tests/live-split-whatsapp-ui.cjs`, `tests/admin-plan-whatsapp-ui.cjs`. For the database integration case, install `@electric-sql/pglite` in a temporary npm prefix, set NODE_PATH to that prefix's node_modules and set WA_TEST_PGLITE=1. The integration case uses a disposable embedded PostgreSQL instance with simulated Meta calls.

## Tenant automation

Go to **Tenants → WhatsApp bills → Cloud API**. Open from the building header for all tenants, or use the individual WhatsApp icon for a single tenant. Schedules always apply to the entire building. The billing month controls the invoice list, bulk sends and history.

Tenant features share the existing backend token, phone number, Graph API version, webhook, app secret and language setting. They require a separate building allowlist and template selection. No tenant template is enabled by default. Add only the names of templates approved in your WhatsApp account. The following example enables all three for a sample building. Replace 123 with your own internal building ID before activation.

```dotenv
WHATSAPP_BUILDING_IDS=123
WHATSAPP_TENANT_TEMPLATES=tenant_monthly_invoice,tenant_payment_received,tenant_payment_reminder
WHATSAPP_TENANT_PORTAL_BUTTON=true
```

Use the production server's shared environment file. Restart the backend and release the mobile changes. When disabled, the building's Cloud API panel displays its numeric ID. No changes to the Meta callback URL are needed. Confirm that the production sender is subscribed to messages and status callbacks. Check that the server can launch Puppeteer with its bundled browser or set PDF_BROWSER_PATH.

### Tenant template contract

Use an English utility template for each approved purpose. The invoice has a **Document** header. The receipt and reminder have no variable header. With the portal button enabled, all three templates use a dynamic Visit Website button at index 0 with `https://expenselyt.com/tenant-portal?phone={{1}}`. That parameter is the ten-digit local phone number. Keep it separate from body parameters. Set WHATSAPP_TENANT_PORTAL_BUTTON=false if all enabled tenant templates omit the button.

**tenant_monthly_invoice** uses the tenant, building, room, billing month, rent, electricity, remaining charges and invoice total. The document is generated from one saved invoice, rendered in memory, and sent to Meta as media for that message. The app does not create a public PDF link.

```text
Hello {{1}}, your invoice for {{2}}, room {{3}}, for {{4}} is attached.
Rent ₹{{5}}
Electricity ₹{{6}}
Other charges ₹{{7}}
Invoice total ₹{{8}}
See the attached invoice for payments and the remaining balance.
```

**tenant_payment_received** reports cumulative payments. The ledger stores the total received, so do not describe variable 5 as the latest installment.

```text
Hello {{1}}, we have recorded your payment for {{2}}, room {{3}}, for {{4}}.
Total received so far ₹{{5}}
Remaining balance ₹{{6}}
Thank you for your payment.
```

**tenant_payment_reminder** uses the outstanding amount after payments.

```text
Hello {{1}}, your invoice for {{2}}, room {{3}}, for {{4}} has an outstanding balance of ₹{{5}}.
Please check your tenant portal for the payment details.
```

### Delivery rules

- Enable only for consenting recipients. The worker checks active records, invoice visibility, phone and amounts before sending. An invoice with a conflicting saved contact number is excluded. STOP or UNSUBSCRIBE revokes matching consents in both modules.
- Building automation starts off. With new invoice delivery enabled, new bills issued through individual and bulk bill generation are eligible. Regeneration and historical spreadsheet imports do not cause an automatic invoice blast.
- Automatic receipts apply to increases in the recorded paid amount, including approved portal requests. The worker checks for new invoice and payment events within the last 24 hours after both consent and automation have been enabled. Multiple changes between checks are reflected in the latest balance. Each distinct cumulative paid amount has separate receipt attempts.
- The reminder runs on the selected day from 1–28 during the 10 am IST hour for that month's unpaid balance. Pending approval, fully paid and newly auto-issued invoices are excluded. The service must be running. No reminders for prior months are sent automatically.
- Review the selected month, template, recipients and count before confirming a bulk send. First attempts are deduplicated by invoice and template purpose. Use Resend for an explicit repeat after a minute. Check unknown outcomes first. History tracks attempts with the latest status for each one. Refresh to get new webhook results.
- Before enabling automation, test one consenting recipient for each approved template. Verify the delivered PDF's tenant, amount and month, the portal OTP flow, and the status after refreshing. No API messages are generated by the local test suite.

For the embedded PostgreSQL test, include `tests/tenant-whatsapp.test.js` with the society tests described above. The test renders a real PDF with simulated media and message endpoints.

## Live Split reminders

Users can message a Live Split friend from the app's business number about their balance, in either direction:

- **Reminder**: the friend owes the user. Template `live_split_payment_reminder`.
- **I owe you**: the user owes the friend. Template `live_split_i_owe_you`.

The server picks the template from the sign of the balance. Both kinds share the same plan limits and the same per-friend daily cap.

### Switching it on

1. Create both templates in WhatsApp Manager (see below) and wait until they are Approved. Each direction turns on when its own template is approved.
2. Set `WHATSAPP_LIVE_SPLIT=true` and restart. The other `WHATSAPP_*` settings are shared with the society and tenant features.
3. In Admin → Plans, turn on **WhatsApp Reminders** for each plan that should have it, and set:
   - a limit (`-1` means unlimited, `0` means no access)
   - a period
   - a per-friend daily cap

   It is off for every plan by default. Admin accounts are unlimited. If a user has more than one plan, the most generous one applies.

### Who receives the message

The friend's number comes from one of two places, tried in this order:

1. **Linked friend.** The friend has an Expense Lite account and has turned on "Allow Live Split reminders from friends" in Profile. Their saved profile mobile is used. The sender never sees the number. If the friend changes their mobile, they have to turn the setting on again.
2. **Number entered by the sender.** The sender types the friend's number and confirms that the friend agreed to receive reminders.

When a friend replies STOP or UNSUBSCRIBE, every saved contact and opt-in for that number is removed.

### Template contract

Both templates: category Utility, language `en`. WhatsApp Manager does not allow a variable to be used twice, so the two templates have different variable lists.

- `live_split_payment_reminder` body variables:
  - `{{1}}` friend name
  - `{{2}}` sender name
  - `{{3}}` pending amount with currency, for example `₹1,500`
- `live_split_i_owe_you` body variables:
  - `{{1}}` friend name
  - `{{2}}` amount with currency
  - `{{3}}`, `{{4}}`, `{{5}}` sender name, the same value each time
- Headers and buttons are static. The code sends no header or button parameters, so website buttons must use a **Static** URL.

### Delivery rules

A reminder is sent only when all of these are true:

- the template is approved
- the sender's plan allows it and has quota left
- the balance with the friend is not settled in the currency shown, and has the same amount and direction the sender confirmed
- the friend has a number from one of the two sources above
- the per-friend daily cap is not used up
- no other send to that friend is in flight, and the last one was more than 60 seconds ago

Failed and cancelled sends do not count against the quota. Delivery status comes back through the shared webhook and is stored in `live_split_wa_delivery`, whose `kind` column is `reminder` or `owe`. The amount is always stored as a positive number.
