# hosting.com Coffee & Food Campaign

[Deploy the Test site on Enhance at campaign.eyhost.top](docs/enhance.md)

A local Test implementation built with React, TypeScript, Express and MariaDB or MySQL. No Docker, hosted database, external messaging, billing mutations or automatic payouts. Live mode deliberately refuses startup while release gates remain open.

## Current local preview

Open http://127.0.0.1:3001. The server is bound to loopback only.

**Local demo admin** — Open [/staff](http://127.0.0.1:3001/staff) on this development machine, then choose **Sign in as demo admin** or enter `admin@example.test` and submit. No OTP or authenticator is needed for this shortcut. Anyone with access to this local preview can act as the Test administrator. The opt-in flag `LOCAL_DEMO_ADMIN=true` is in the ignored local .env. Keep it off on shared, staged and deployed systems. Set it to false and restart to disable the shortcut and block its sessions. Normal admin login requires MFA as described below.

- Customer: `ayesha@example.test` (two fictional vouchers)
- Partner: `partner@example.test` (Garden Coffee branches)
- Test branch PIN: `246810`
- Submit the sign-in form, then run `npm run inbox` in a local terminal to read the fictional OTP. This command drains pending jobs to the private local Test inbox.
- Admin: `admin@example.test`; configure MFA first with `node --import tsx scripts/provision-admin.ts admin@example.test`. Import the URI in the resulting private onboarding file into an authenticator and remove that file. Admin sign-in requires both the email OTP and authenticator code.
- `/r/DEMO-1-1` preselects the fictional Garden Coffee Dhanmondi branch across sign-in. `/dashboard` opens the app.

## Setup

Verified development runtime: Node 22.23.0, npm 10.9.8, MySQL 8.4.13.1 on macOS ARM64. Versions are locked in package-lock.json.

```sh
npm ci
npm run setup
# Configure .env for a dedicated local MySQL Test database and private storage.
npm run migrate
npm run seed
npm run dev
```

Development UI: http://localhost:5173; API: http://127.0.0.1:3001. For the built app:

```sh
npm run build
npm start
```

Set `APP_URL` to the browser-facing origin when testing generated login links. Development defaults to port 5173; the built preview uses port 3001. On this machine MySQL uses `/tmp/mysql.sock`; set `TEST_DATABASE_SOCKET` to your server's actual socket, or configure a verified TLS connection before using TCP on another host. Never reuse the Test database/user/keys for Live.

`provision-local-db.mjs` is a one-time helper for a freshly installed local MySQL server with an empty root password. It is **not** a general-purpose database reset script. It creates `campaign_test`, stores random credentials privately, and sets the fresh root password. Do not rerun it on an existing server. The supplied environment is already provisioned.

## Verification

```sh
npm test
npm run test:db
npx playwright install chromium
npm run test:browser   # run build first, starts a temporary loopback server
npm run worker        # one bounded local-only queue pass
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

Customers and partners can open **Phone sign-in settings** after signing in by email. Verify the number using the local Test inbox (`npm run inbox`), then choose **Verified phone number** on the sign-in screen. Binding requires an email-authenticated session from the last 15 minutes. Ownership conflicts are held for review and never overwrite another account's contact.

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

Settings stores Test configuration only. Use fictional provider details. Leaving a saved password or key blank preserves it. The local worker never contacts the configured providers.

## Phase 10 Test tools

Apply migration 040 with `npm run migrate` and build with `npm run build`. Start the built application with `npm start`. In Administration → Settings → Example messages, select a template and use **Preview with sample data** before saving. Previews do not queue a message. Template edits affect future messages. The voucher-ready message is fixed. Integrations shows the configured sender.

- `npm run check:operations` checks queue delays, failed deliveries, expired leases, failed refund sync and private storage. Local failure fixtures can raise alerts.
- `npm run test:restore` runs an isolated recovery drill using MySQL 8.4 server and client binaries, Node, Playwright Chromium and the built app. It creates temporary fictional data and removes its own temporary directory. This does not back up the running application.

See [operations](docs/operations.md) for recovery and rollback details.

For routine regression checks, run `npm run build` followed by `npm run test:isolated`. This keeps new test accounts, OTPs, screenshots and simulated failures out of the preview. See [local rollback and recovery](docs/operations.md#rehearse-compatible-application-rollback) for prerequisites and release archive commands.

In Admin → Settings, save fictional SMTP or SMS credentials and use the local check to verify decryption and sample rendering. The [protocol checks](docs/operations.md#local-email-and-sms-checks) require development dependencies and OpenSSL with `req -addext` support. The app keeps external delivery off.

See the [acceptance review](docs/requirements-review.md) for the current Test scope and release dependencies. For existing installations, follow [migrations 042–048](docs/operations.md#migrations-042048-and-test-recovery) before starting the new build.

## Temporary Test administrator access on Enhance

MFA is required by default. For a restricted Test site with fictional data, set APP_MODE=test and TEST_ADMIN_MFA_REQUIRED=false in both the HTTP worker and private SSH environment. Keep LOCAL_DEMO_ADMIN=false. Restart the worker after deployment. Only admin@example.test can use this option. Enrolled authenticators are preserved. Anyone with access to the private inbox can sign in as this Test administrator, so keep inbox output private.

At /staff request an email code, then run in the website SSH session:

```sh
cd ~/deploys/current
export DOTENV_CONFIG_PATH="$HOME/.campaign-test.env"
npm run inbox -- admin@example.test
```

Enter the single-use code within five minutes. Admin Settings → SMTP email stores Test settings only. No external mail is sent. To restore MFA, remove the flag or set it to true in both places and restart. OTP-only sessions are refused while MFA is required. Enroll the authenticator before the next standard login.
