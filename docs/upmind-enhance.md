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

In Campaigns, edit the active automatic campaign. Choose at least one active branch. Set Minimum payment in USD from 0.00 through 1,000,000.00. The payment must exceed the limit. Use 0.00 for any positive USD amount. The default is 15.00. The signed rule endpoint returns the current threshold in cents. Upmind must read it before posting any customer data. Unpaid or non-USD submissions fail validation. A payment at or below the active limit is recorded as rejected. Review decisions use the current campaign. Existing issued vouchers keep their offer and expiry.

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
