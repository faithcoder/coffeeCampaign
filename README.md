# hosting.com Coffee & Food Campaign

For optional [live SMTP and BulkSMSBD delivery](docs/enhance-delivery.md), use the owner switch after setup. The default installation keeps messages local.

[Deploy from GitHub](docs/enhance-github.md) · [Upload an archive](docs/enhance-laravel.md) · [Validation and migration history](DEPLOYMENT.md) · [Existing Node.js Test site](docs/enhance.md)

For Enhance GitHub deployments, follow the first-time setup before using `bash scripts/deploy-enhance.sh` and publishing `laravel/public`. For manual uploads, run `npm run build:enhance` locally. The standalone Test release runs on PHP and local MariaDB without a Node service. It requires an empty, separate Test database and private storage. Keep the existing website available for rollback. The Node commands below apply to the original application and local verification.

For the current Laravel receiver, follow the [Upmind v2 upgrade and activation guide](docs/upmind-enhance.md). Existing Enhance installations require the explicit 056 to 057 upgrade. The original v1 invoice endpoint is disabled on Enhance.

## Original Node deployment and staff access

Set the GitHub build script to `npm ci --include=dev && npm run build`, the worker command to `npm start` and the HTTP proxy port to the same value as PORT. Use Node 22.12+ within version 22. The startup check can rebuild missing output if development dependencies are installed. Back up MariaDB and private storage before updating. Keep secrets outside the deployment directory.

After deploying this revision, use a private interactive SSH terminal as the website user. Verify the private environment file points to the same Test database, keys, delivery modes and storage as the worker.

```sh
cd ~/deploys/current
export DOTENV_CONFIG_PATH="$HOME/.campaign-test.env"
npm run migrate && node --import tsx scripts/setup-owner.ts
```

Run owner setup once. It generates a reusable password for abdullah.alarif@hosting.com and prints it once. Save it privately. If this address already exists, setup stops without replacing the account. Do not run seed on the deployed database.

- Open /superass and submit the owner email and password. The owner signs in with a password only. Keep this unique generated password in a password manager.
- Use Settings → Add Users within 15 minutes of sign-in to create administrators with individual passwords of 12–128 characters. They sign in at /staff. Existing OTP staff accounts can select Use a verification code. The seeded demo exception does not affect owner authentication.
- When an email is missing from Settings → Add Users, search for the full address and choose Check account type. Customer and partner sign-in uses verification codes. For an existing administrator without a password, the super admin can choose Set password. Password changes end existing sessions.
- At /partner, each partner administrator email or Bangladesh mobile can receive a one-time code for that partner’s active branches. Branch administrator contacts and verified shop numbers can sign in for matching active branches, including those saved before this update. Each number or email is a separate login. Use distinct contacts to keep branches separate. A shared device can view branch statements and approve redemptions.
- Team access controls additional branch management permissions. Personal mobile links sign into the linked account. Unlinking removes that personal link only. To revoke access, also replace or remove matching directory contacts, replace verified shop numbers and review team assignments. Contacts already connected to a different role require review.
- Customers use / and partners use /partner. Partners → Team access shows invitation status and expiry. Copy or resend a pending link within 48 hours. The recipient must verify the invited email.
- Verify /api/ready after migration. Leave LOCAL_DEMO_ADMIN=false on Enhance.

### Administrator and customer management

Sign in again after deployment to obtain a password-authenticated session. Under Settings → Add Users, password administrators can list administrators, create administrators and reset passwords. Resetting a password signs that user out everywhere. Only the owner can change the owner password. Legacy verification-code accounts keep their sign-in method. Existing passwords are never displayed.

Customers → Add customer and Customers → customer details → Issue another voucher require a distinct, unused paid invoice matching the email. Check invoice previews eligibility. The same check runs under a database lock on submission. The source is the stored signed Upmind v1 event. This does not query billing in real time or detect subsequent refunds. The upstream sender must sign only eligible paid invoices. With automatic issuance enabled, successful payments already have vouchers and cannot be reused. To queue new signed events for dashboard issuance instead, set TEST_UPMIND_REVIEW_ONLY=true and restart. The default remains automatic. Test grants use a separate reserved TEST: reference and do not verify a payment.

Admin-created branches receive unique BR- codes followed by four digits (for example BR-0042), including leading zeros. By default they join active and scheduled campaigns and their unexpired available vouchers. Select Assign campaigns later to limit participation. For an existing active branch, open Partners → Branches and choose Include in all active and scheduled campaigns and valid vouchers. This also replaces a numeric or long generated code and keeps the original QR as an alias. Branch PINs accept any nonempty text. Use a secret that is hard to guess. For normal issuance, verify payment, campaign eligibility and recipient details. For an exceptional voucher, a password administrator can select **Custom Invoice** under Customers → Add customer or Issue another voucher. Enter a unique reference such as EX-2026-001 and a private reason. The customer sees SPECIAL:EX-2026-001. This skips the Upmind payment check, keeps campaign and recipient checks, and records the reason in the audit log. Existing Upmind invoice numbers and repeated custom references are rejected. Select a campaign to issue a voucher. The confirmation popup displays the code and a copy button. Email and SMS are queued independently in the issuance transaction. For BulkSMSBD 1032, confirm approval of the outbound IP before retrying the existing SMS from Deliveries. Check Deliveries for the outcome. A unique manually entered mobile can receive a first sign-in SMS. The correct OTP verifies it. Upmind accounts, conflicting numbers and ambiguous records require email sign-in and separate phone verification. Existing verified contacts take priority. Manual issuance does not contact Upmind. Enforce any refund restrictions in billing separately.

### Optional external tests

Run `npm run migrate` with the site's private database environment to apply 056_delivery_mode.sql before starting the new worker. Existing vouchers retain their original references. New voucher codes are randomly selected from HC-0001 through HC-9999, without reuse. A full pool blocks new issuance.

Settings → Add Users lists administrators only. For customer removal, the super admin opens Customers → Customer details → Remove customer and confirms. Resolve active vouchers and independent branch contacts first. Historical transactions remain linked to the original user ID. Manage businesses and branch assignments in Partners.

Partners open Statement and select a row or View to see bill and settlement details and submit a receipt when eligible. Filters and CSV export apply to the full matching set.

Settings → Add Users manages administrator accounts. Settings → Email & SMS controls outgoing messages. Delivery starts in Test after this upgrade. Test messages stay local, including OTPs. Check SMTP authentication and SMS balance without sending messages. Save both provider configurations before enabling Live. To authorize all supported destinations, set these Enhance worker variables and restart the worker.

```dotenv
APP_MODE=test
EMAIL_DELIVERY_MODE=allowlist
TEST_SMTP_HOST=mail.campaign.eyhost.top
TEST_EMAIL_ALLOWLIST=*
SMS_DELIVERY_MODE=allowlist
TEST_SMS_ALLOWLIST=8801*
```

Sign in with an administrator password and confirm Live to send new messages to valid non-.test email addresses and Bangladesh mobile numbers (013–019). SMS charges apply. This affects all message types, including invitations, login codes, vouchers and reminders. Local preview buttons stay local. Switching modes invalidates unsent external jobs from earlier modes, including pre-upgrade jobs. Request fresh codes or invitations as needed. Previously submitted messages cannot be recalled. The delivery switch only controls messaging and leaves billing and application mode unchanged.

Use the full mailbox as SMTP username, a separate sender name, and port 587 STARTTLS or 465 TLS. Test SMTP connection verifies authentication. Send test email queues a real message to an approved destination. For BulkSMSBD use sender Hosting.com, endpoint https://bulksmsbd.net/api/smsapi and a freshly rotated API key. Check SMS balance uses HTTPS POST. No HTTP fallback. Local sample buttons always use fictional recipients.

Deliveries refreshes every five seconds while visible. SMS submitted indicates gateway acceptance. For an accepted test SMS, open the row and select Confirm test SMS received only after checking the phone. This records an administrator confirmation. The server polls every five seconds and checks reminders once per minute. Deliveries → Process pending deliveries runs a bounded pass on due jobs. Provider acceptance does not prove inbox receipt. Inspect errors before retrying. A network interruption can cause duplicate submissions. Old local jobs stay local. Request a fresh OTP or resend invitations through Team access. The inbox command also processes due jobs, so keep its configuration consistent with the worker.


## Current local preview

Open http://127.0.0.1:3001. The server is bound to loopback only.

**Local demo admin** — Open [/staff](http://127.0.0.1:3001/staff) on this development machine, then choose **Use a verification code** and **Sign in as demo admin** or enter `admin@example.test` and submit. No OTP or authenticator is needed for this shortcut. Anyone with access to this local preview can act as the Test administrator. The opt-in flag `LOCAL_DEMO_ADMIN=true` is in the ignored local .env. Keep it off on shared, staged and deployed systems. Set it to false and restart to disable the shortcut and block its sessions. Normal admin login requires MFA as described below.

- Customer: `ayesha@example.test` (two fictional vouchers)
- Partner: `partner@example.test` (Garden Coffee branches)
- Test branch PIN: `246810`
- Submit the sign-in form, then run `npm run inbox` in a local terminal to read the fictional OTP. This command drains pending jobs to the private local Test inbox.
- Admin: `admin@example.test`; configure MFA first with `node --import tsx scripts/provision-admin.ts admin@example.test`. Import the URI in the resulting private onboarding file into an authenticator and remove that file. Admin sign-in requires both the email OTP and authenticator code.
- `/r/DEMO-1-1` preselects the fictional Garden Coffee Dhanmondi branch across sign-in. Laravel redirects older `/dashboard` links to `/` with receipt parameters intact.

## Setup

Verified development runtime: Node 22.23.0, npm 10.9.8, MariaDB 11.8.10 on macOS ARM64. Versions are locked in package-lock.json.

```sh
npm ci
npm run setup
# Configure .env for a dedicated local MariaDB Test database and private storage.
npm run migrate
npm run seed
npm run dev
```

Development UI: http://localhost:5173; API: http://127.0.0.1:3001. For the built app:

```sh
npm run build
npm start
```

Set `APP_URL` to the browser-facing origin when testing generated login links. Development defaults to port 5173; the built preview uses port 3001. For local socket access set `TEST_DATABASE_SOCKET` to your server's actual socket, or configure a verified TLS connection before using TCP on another host. Never reuse the Test database/user/keys for Live.

`provision-local-db.mjs` is a one-time helper for a freshly installed local MySQL server with an empty root password. It is **not** a general-purpose database reset script. It creates `campaign_test`, stores random credentials privately, and sets the fresh root password. Do not rerun it on an existing server. The supplied environment is already provisioned.

## Verification

```sh
npm test
npm run test:db
npx playwright install chromium
npm run test:browser   # run build first, starts a temporary loopback server
npm run worker        # one bounded queue pass
```

Database/browser tests create uniquely named fictional records in the dedicated Test database; do not point them at customer data. Screenshots are in `docs/screenshots`. The browser test uses a generated fictional account and does not consume the two customer demo vouchers.

## Implemented

- Strict Test-only runtime, separate configuration slots, private storage, local inbox and receiver.
- Database migrations, seeded partners/outlets, campaigns and vouchers, unique invoice/voucher/redemption/allocation constraints.
- Email OTP, verified email contacts, sessions, CSRF, persistent limits, proxy-chain resolver and admin TOTP MFA.
- Signed v1 issuance, original offer/expiry on retries, pending requests and audited approval/rejection. Upmind owns ready email by default. For an isolated Test Inbox simulation, see [voucher email setup](docs/operations.md#voucher-email-in-test). Phone/name remain unverified input.
- Responsive customer and partner redemption flows with acknowledgement, short-lived intents, cashier PIN or branch-member approval and atomic single-use settlement.
- Callback outbox with local receiver, deduplication and persisted simulated retries; no external transport.
- Private image receipt uploads with decode limits and metadata removal, admin review, payout holds and atomic Test payout reservation/approval/cancellation/payment-record endpoints.
- Admin overview and basic section/review screens.

This is a development milestone, not the full roadmap or a production-ready release. See [progress](docs/progress.md) for missing features and exact verification evidence, and [operations](docs/operations.md) for runtime and release gates.

## Phone sign-in, partner invitations and campaign editing

Customers and partners can open **Phone sign-in settings** after signing in by email. Verify the number using the local Test inbox (`npm run inbox`), then choose **Mobile number** on the sign-in screen. Binding requires an email-authenticated session from the last 15 minutes. Ownership conflicts are held for review and never overwrite another account's contact.

Administrators can use **Partners → Invite a partner team member** to assign specific branches. The local inbox contains the invitation link; the recipient must verify the invited email before access is granted. Revoking an invitation blocks acceptance. Removing branch access revokes the user's sessions and pending invitations that could restore that access.

Use **Campaigns → Create campaign / Edit campaign** for offers, terms, BDT values, validity, issue windows, participating branches and automatic Upmind selection. Dates in the editor are explicitly UTC. Previously issued vouchers retain their snapshots. Concurrent edits require reloading rather than overwriting another administrator's changes.

```sh
npm run migrate
npm run build
npm run test:db
npm run test:browser:phase3
```

The Phase 3 browser check starts its own temporary loopback server and exercises fictional phone sign-in, invitations and campaign editing. Migration 032 signs out legacy Test sessions once.

For a lost administrator authenticator, the trusted local operator can run:

```sh
node --import tsx scripts/provision-admin.ts admin@example.test --recover --reason 'Documented identity verification and recovery reason'
```

Verify the administrator's identity before invoking this offline procedure. It rotates the secret, revokes sessions and outstanding email challenges, and records the reason. Import and then remove the private onboarding file. This is not exposed as a public recovery endpoint.

## Branch operations and discovery

Partners can open **Branch management** to edit assigned branch details, mark a branch active/inactive, set optional coordinates, rotate the cashier PIN, verify a shop SMS contact, and preview/print a QR standee. PIN/contact changes require a sign-in within the last 15 minutes. A new phone does not replace the current verified contact until its OTP is verified. Use `npm run inbox` for Test SMS codes.

Administrators can add partners/branches in **Partners → Add a partner or branch**, then invite team members. Newly created branches must also be included in a campaign before newly issued vouchers can use them; issued vouchers retain their branch snapshots.

Customers can search eligible branches, enter a standee branch code, scan its QR when their browser supports it, or explicitly request nearby sorting. Location stays in browser memory. Scanning/opening `/r/<code>` preselects the branch across login; always confirm its name/address. The QR grants no redemption authority. If scanning is unsupported, use the phone's camera to open the link or enter the code. Real phone use requires the configured application origin to be reachable from that phone; local Test standees use this computer's loopback preview.

**Visit history** now provides pagination, search, Bangladesh-date ranges, bill bands, receipt/payout filters and spreadsheet-safe CSV export. Exports enforce the same ownership/membership scope and are capped at 5,000 rows.

```sh
npm run migrate
npm run build
npm run test:browser:phase6
```

The Phase 6 browser check starts a temporary local server and uses fictional records and simulated location/camera behavior. It also decodes the generated QR image independently.

## Local settlement and delivery tools

After admin MFA setup, request a code at the sign-in screen and run `npm run inbox -- admin@example.test` to see only an active login OTP for that account. Enter the separate authenticator code from your device. Never share inbox output or the onboarding file.

In Test, redeem a voucher and use the local receipt reminder link to reopen that visit after login. In Administration → Receipts, review the evidence. In Payouts, reserve one partner's approved rows, approve the batch and record a fictional transfer with its Bangladesh date and a JPEG, PNG or WebP proof image. Only administrators can view transfer proof. See Redemptions for paid corrections. Partner users can filter their statement and export CSV.

Settings stores Test configuration only. Use fictional provider details. Leaving a saved password or key blank preserves it. Local mode keeps messages in the application.

## Phase 10 Test tools

Apply migration 040 with `npm run migrate` and build with `npm run build`. Start the built application with `npm start`. In Administration → Settings → Example messages, select a template and use **Preview with sample data** before saving. Previews do not queue a message. Template edits affect future messages. The voucher-ready message is fixed. Integrations shows the configured sender.

- `npm run check:operations` checks queue delays, failed deliveries, expired leases, failed refund sync and private storage. Local failure fixtures can raise alerts.
- `npm run test:restore` runs an isolated recovery drill using MySQL 8.4 server and client binaries, Node, Playwright Chromium and the built app. It creates temporary fictional data and removes its own temporary directory. This does not back up the running application.

See [operations](docs/operations.md) for recovery and rollback details.

For the Enhance migration, run `npm run build` followed by `npm run test:mariadb`. See the [Laravel Test worker and handover](DEPLOYMENT.md#delivery-settings-and-test-worker). This keeps new test accounts, OTPs, screenshots and simulated failures out of the preview. See [local rollback and recovery](docs/operations.md#rehearse-compatible-application-rollback) for prerequisites and release archive commands.

In Admin → Settings, save fictional SMTP or SMS credentials and use the local check to verify decryption and sample rendering. The [protocol checks](docs/operations.md#local-email-and-sms-checks) require development dependencies and OpenSSL with `req -addext` support. External delivery is off by default.

See the [acceptance review](docs/requirements-review.md) for the current Test scope and release dependencies. For existing installations, follow [migrations 042–048](docs/operations.md#migrations-042048-and-test-recovery) before starting the new build.

## Temporary Test administrator access on Enhance

MFA is required by default. For a restricted Test site with fictional data, set APP_MODE=test and TEST_ADMIN_MFA_REQUIRED=false in both the HTTP worker and private SSH environment. Keep LOCAL_DEMO_ADMIN=false. Restart the worker after deployment. Only admin@example.test can use this option. Enrolled authenticators are preserved. Anyone with access to the private inbox can sign in as this Test administrator, so keep inbox output private.

At /staff select Use a verification code and request an email code, then run in the website SSH session:

```sh
cd ~/deploys/current
export DOTENV_CONFIG_PATH="$HOME/.campaign-test.env"
npm run inbox -- admin@example.test
```

Enter the single-use code within five minutes. Admin Settings → SMTP email stores Test settings only. Demo addresses ending in .test stay local. To restore MFA, remove the flag or set it to true in both places and restart. OTP-only sessions are refused while MFA is required. Enroll the authenticator before the next standard login.
