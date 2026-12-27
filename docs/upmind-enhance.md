# Upmind v2 on campaign.eyhost.top

The Laravel website uses a Test database with separately controlled real SMS and email. Intake and the HTTPS webhook default to off. Exchange only synthetic invoices and controlled contact details during integration testing. Never send internal OTP, database, storage or application keys to Upmind.

## Upgrade the current installation

1. Turn off Enhance auto deploy. Back up MariaDB, private storage and the shared environment as a consistent set. Schedule a maintenance window and pause the campaign cron. Schema 056 rejects the additional migration once it is registered, so keep writes paused until release 057 is active and verified.
2. Keep the existing database, keys, mail, IP and storage settings. Keep INVOICE_INTAKE_ENABLED=false and UPMIND_WEBHOOK_ENABLED=false. Confirm the database name below. Choose feature/laravel-migration in Enhance and use this one-time GitHub build script.

```bash
set -e
export PATH="$HOME/.nvm/versions/node/v22.24.0/bin:$PATH"
bash scripts/deploy-enhance.sh --upgrade-invoices campaign1_coffee_test
```

3. Click Deploy Now. The upgrade checks the database name and prior checksums before adding payment columns and the customer ID index. It can verify an already registered 057. Never use --init-test on this installation. MariaDB DDL commits independently. If activation fails, inspect the schema and migration record under maintenance. Restore the matched backup and prior release if necessary before accepting writes.
4. In SSH, run the following checks. Confirm the dashboard loads and review the Integrations screen.

```bash
cd "$HOME/deploys/current/laravel"
php artisan campaign:verify
php artisan route:list --path=api/integrations/upmind/v2
```

5. Resume the existing campaign cron and remove maintenance once verified. Restore the permanent build script for all later deployments.

```bash
set -e
export PATH="$HOME/.nvm/versions/node/v22.24.0/bin:$PATH"
bash scripts/deploy-enhance.sh
```

## Configure the test exchange

In Campaigns, edit the active automatic campaign. Choose at least one active branch. Set Minimum payment in USD from 0.00 through 1,000,000.00. The payment must exceed the limit. Use 0.00 for any positive USD amount. The default is 15.00. Send records directly to the v2 voucher POST endpoint. Laravel applies the campaign minimum internally for signed issuance only. Unsigned customer collection has no payment minimum. Unpaid or non-USD submissions fail validation. A payment at or below the active limit is recorded as rejected. Review decisions use the current campaign. Existing issued vouchers keep their offer and expiry.

Ask Upmind to confirm its voucher-ready email is disabled, while its usual invoice receipts remain enabled. Confirm the product filter, settled USD source and test window. Once confirmed, generate a separate 64-character lowercase hex key with `openssl rand -hex 32` in a private terminal. Share it securely with the assigned engineer. Use a different key per environment and direction. Replace the placeholder in the website account's ~/campaign-shared/.env. Edit existing entries in place.

```dotenv
TEST_VOUCHER_EMAIL_OWNER=app
UPMIND_EMAIL_SUPPRESSED=true
UPMIND_SIGNING_SECRET=REPLACE_WITH_PRIVATE_INBOUND_KEY
INVOICE_INTAKE_ENABLED=true
TEST_UPMIND_REVIEW_ONLY=true
UPMIND_WEBHOOK_ENABLED=false
```

Redeploy with the permanent script. Review mode holds qualifying submissions in Requests. Set TEST_UPMIND_REVIEW_ONLY=false and redeploy to issue automatically after acceptance. Disable intake and redeploy if traffic must stop.

Use approved test destinations. Check [delivery settings](enhance-delivery.md) before approving. Test delivery stays in the local inbox. Real email requires saved SMTP, Live delivery and an approved destination. One notification is queued per automatic issuance. A job is not a guarantee of receipt. Investigate uncertain results with the provider before resending.

Search Requests or Vouchers by Upmind customer ID. Under Vouchers open an unused, unexpired voucher, enter the reason, choose Resend email or Resend SMS and confirm. A recently authenticated staff administrator is required. SMS prefers the verified customer phone and otherwise uses the signed v2 invoice phone, subject to ownership checks. Three resends per channel per voucher per hour are allowed. Each intentional resend is audited and may incur charges.

## Enable external redemption events separately

Obtain the exact HTTPS receiver URL from Upmind. Confirm its ownership and ensure it has no credentials, port override, query or fragment. Agree the webhook signature, replay handling and refund policy. Generate another independent key and edit these three entries only after approval.

```dotenv
UPMIND_WEBHOOK_URL=https://REPLACE_WITH_APPROVED_HOST/RECEIVER_PATH
UPMIND_WEBHOOK_SECRET=REPLACE_WITH_PRIVATE_CALLBACK_KEY
UPMIND_WEBHOOK_ENABLED=true
```

Redeploy. Only invoices submitted while the webhook is enabled are enrolled. Older simulated events stay local. The webhook runs independently of email and SMS delivery mode. The worker checks the original destination before sending and never follows redirects. If a destination changes, investigate pending jobs before retrying. Review Deliveries for failures. Upmind must store each redemption reference once and enforce its own refund restrictions. Disable the webhook separately to stop outbound attempts.

## Temporary unsigned data collection

For a controlled Test exchange set `UPMIND_UNSIGNED_INBOX=true` in the shared environment after deploying this release. Run `php artisan config:cache && php artisan campaign:verify` from the current Laravel directory. Close the inbox by setting the flag to false and repeating those commands. No migration is needed. This flag is independent of invoice intake. Leave the signed routes and their credentials unchanged.

Send one JSON object per POST to `https://campaign.eyhost.top/api/integrations/upmind/v2/vouchers` with Content-Type application/json. Omit both X-Upmind-Signature and X-Upmind-Timestamp for collection. Either header selects signed processing, with no fallback on authentication errors. Only email is required. Optional fields are customerName, customerId (string), phone, invoiceNumber, amountMinor (integer, include currency), currency, paymentStatus and paidAt (UTC ISO timestamp to seconds). Unknown fields are discarded. Maximum 8192 bytes, 30 requests per minute per resolved IP and 120 total per minute. HTTP 202 means unverified receipt only. Identical accepted fields deduplicate. Anyone can submit while open. Use synthetic data first and arrange replay with the sender. Do not treat the data as evidence of payment or identity.

The super admin can search under Integrations. The encrypted private file unsigned-inbox.enc holds at most 500 distinct submissions and rejects overflow with HTTP 503. Entries older than seven days are removed on the next inbox read or write. Preserve the Laravel application key to read the file. No customer, invoice, voucher, message or webhook is generated by this route.

## Signed customer sync on the v2 POST URL

Use the existing invoice intake configuration and dedicated UPMIND_SIGNING_SECRET. Share only that secret using a private password manager. It also authorizes signed invoice requests. No key rotation or new route is required. Send one UTF-8 JSON object containing `"purpose":"customer_sync"` and email. The optional customer fields follow the collection format above. Sign the exact serialized body with HMAC-SHA256 over Unix seconds, POST, /api/integrations/upmind/v2/vouchers and body joined by single LF bytes. Use the 64-character secret as text. Send X-Upmind-Timestamp and lowercase hexadecimal X-Upmind-Signature. The purpose belongs in the signed body. Requests with that purpose require authentication even when public collection is open.

HTTP 202 with status received confirms signed collection only. Find signed invoices under Requests. Integrations lists unsigned submissions and submissions without invoice numbers. This inbox shares seven-day retention and 500-record capacity with unsigned collection. Collection alone never issues a voucher. Signed entries with invoice numbers persist in Requests for manual decisions. Paid invoice requests omit purpose and still require validatedCode. To close public collection, set UPMIND_UNSIGNED_INBOX=false and refresh the Laravel config cache. Signed sync remains available while invoice intake is enabled. Disable INVOICE_INTAKE_ENABLED to pause both signed flows.

## Review signed customer submissions

The v2 POST URL and sender payload stay unchanged. New signed customer_sync records with invoice numbers create a pending MariaDB request. With signed intake enabled, the existing campaign:deliver cron also imports retained verified invoices on its next run. Look for “Imported N signed requests for review” in the worker log. Existing invoice numbers retain their decisions. Unsigned records and records without invoices stay in Integrations. Expired inbox records require replay. No new migration is needed.

Requests opens on Pending review. Choose All statuses to find earlier decisions. The sidebar includes pending synced invoices. A valid signature authenticates the sender only. Check eligibility in Upmind before approval, especially when no payment amount was supplied. A subsequent signed paid invoice for a matching pending sync supplies payment evidence and applies the campaign minimum. Manual sync approval requires a recent staff login, application email ownership and an active automatic campaign. It issues a manual voucher and queues its email and SMS in the same transaction. Live delivery may send real messages.

Select individual pending rows or all pending rows on the current page (up to ten), choose Approve selected, check the invoice list and confirm. For a single pending request, open the details and choose Approve or Reject. The decision takes effect immediately. Any failed decision rolls back the entire batch. Refresh stale results before retrying. Decisions are audited per request. To pause signed imports disable INVOICE_INTAKE_ENABLED and refresh the config cache. Already imported requests persist.
