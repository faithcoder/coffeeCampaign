# Local operations and Enhance release preparation

## Verified locally

Node 22.23.0, npm 10.9.8, MySQL 8.4.13.1, local Unix socket `/tmp/mysql.sock`. MySQL is managed by Homebrew (`brew services start|stop|restart mysql@8.4`). The app binds to 127.0.0.1:3001. `.env` and private credentials are mode 0600; private storage is outside the frontend build and source web roots.

The Homebrew install also installed/upgraded its dependencies (including OpenSSL, compression libraries, protobuf and ICU). The fresh MySQL root password was randomized; its recovery credential is in ignored `private/mysql-admin.json`. Do not commit or expose this file. Use a separate least-privilege runtime DB account before deployment; the current Test account also owns migrations.

## Enhance prerequisites — not yet verified

Confirm the available Node 22-compatible runtime, MySQL version, process manager, entry-point support, persistent mount paths, Unix socket or verified TLS connection, and scheduled runner behavior on the actual Enhance server. No deployment has been performed. Do not enable Live until the remaining application and agreement gates pass.

Build with `npm ci && npm run build`. Runtime entry point: `dist/server/index.js`. Run migrations from the release directory before starting the compatible application version. Configure the process manager to set its working directory to the project root and restart on failure. The worker currently runs from TypeScript using `npm run worker`; a deployment without dev dependencies can execute compiled `dist/server/worker.js` after build. It is a bounded one-pass worker suitable for a scheduler. MySQL row locks with SKIP LOCKED prevent two local workers from processing the same row concurrently; delivery effects and their state are committed together in Test.

Public serving must expose only the application/reverse proxy, not the repository root or private directory. Configure restrictive file permissions. `APP_URL` must be the public HTTPS origin and controls secure cookies. A separate process/database/storage/keys for each environment is required; the current binary rejects Live entirely.

## Proxy contract

`socket.remoteAddress` is the initial client. Only configured `TRUSTED_PROXY_CIDRS` may extend the chain; X-Forwarded-For is walked right to left until the first untrusted address. Malformed chains fall back to the socket peer. No blanket Express proxy trust and no CF-Connecting-IP trust are enabled. The same resolved address feeds persistent limits.

Confirm Enhance sanitizes/appends headers, Cloudflare-to-origin restrictions, and every trusted hop against staging. Do not copy arbitrary CIDRs into trust configuration. Direct untrusted clients cannot override client IP with a forwarding header. Distinct-client staging rate-limit tests are outstanding.

## Monitoring and retention

- `/api/health` is process liveness; `/api/ready` checks applied migration names and SHA-256 checksums against the release. Ship the migrations directory and start from the release root. Restart after changing release files. Missing or changed migrations return HTTP 503. Extra database migrations are tolerated for additive upgrades. Review compatibility separately.
- Alert on process failures, DB errors, queue `failed` rows, growing pending-job age and private-storage disk use.
- Set an agreed OTP/inbox/session/audit/receipt retention policy before launch; automated retention is not implemented.
- Current Test inbox contains fictional OTPs and is CLI-only. Do not publish its output or private onboarding files.
- Test callback success does not prove actual Upmind refund enforcement; `refund_sync` remains pending.

## Backup and rollback

Before any deployment or migration, stop writes and take a consistent DB backup plus a snapshot of private receipt storage. Keep encryption keys in a separately protected backup; losing them prevents MFA secret recovery. Verify restore in a separate isolated Test database and storage root before enabling traffic. A full backup/restore rehearsal on Enhance remains outstanding.

Application rollback: stop the app/worker and restore the previous compatible build. Do not drop/reverse tables or reseed over business data. Migrations are forward-only, one SQL statement per file, and checksummed. CREATE migrations use IF NOT EXISTS; interrupted ALTER migrations require schema reconciliation as noted below. MySQL DDL auto-commits; do not assume a failed DDL migration transaction rolls back. If a release requires destructive schema changes, write and rehearse a separate migration/rollback plan first.

Never delete redemptions or replay payments to undo an application release. Correct paid financial records using audited compensating entries. Resolve outstanding adjustments with billing. Local dev stop: stop the npm process; optionally `brew services stop mysql@8.4`. Source changes are uncommitted and no remote repository has been modified.

## Required external agreements

1. Upmind owns invoice eligibility in v1; amount/currency/status are absent. The app cannot independently validate the strictly-greater-than-USD-15 threshold from that payload.
2. Upmind owns ready email, including approved-request replay. Do not enable app-owned email without disabling upstream delivery and agreeing a verified payment contract.
3. Confirm invoice-case convention, callback HTTPS receiver, distinct environment secrets and private guide/HMAC vector.
4. Confirm refunds/reversals and actual billing enforcement, FX/VAT/credit/split-payment eligibility policy, SMS disclosure, receipt retention and payout evidence requirements.
5. Supply staging access and perform real SMTP/SMS/webhook tests only with explicit authorization.

## References consulted

Runtime requirements were checked against the official [Express installation guide](https://expressjs.com/en/starter/installing/) and [Vite guide](https://vite.dev/guide/). TOTP follows [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) and its SHA-1 test vectors. The separate private Upmind guide has not yet been supplied; only the bundled development prompt contract was available.

## Phase 3–4 continuation notes

Migrations 026–033 add login-channel context, phone verification challenges, partner invitations/assignments and campaign revisions. Migration 032 signs out legacy Test sessions once. ALTER TABLE auto-commits; an interrupted ALTER before migration bookkeeping requires manual schema/checksum reconciliation. Preserve the schema on application rollback.

Partner invitations are delivered only to the local Test inbox. Revocation checks are repeated at acceptance; membership removal also revokes sessions and pending invitations for the affected branch. Admin MFA recovery is an explicit local operator CLI procedure with reason, audit and session/challenge revocation. It must follow identity verification, not a requester's possession of an email address alone.

The test suites use generated fictional identities. Database suites run sequentially to isolate their controlled outbox clocks; race tests within each suite still issue concurrent requests. Do not run artificial future-clock tests against a shared staging inbox with real queued work.

## Branch operations and QR rollout

Migrations 034–035 add defaulted outlet revision/contact-version values, nullable paired coordinates and separate shop-contact OTP challenges. Branch access is rechecked inside write transactions; paused branches cannot redeem even if an intent already exists. PIN rotation immediately changes what a pending confirmation must verify. Standee data includes no PIN or OTP.

Set `APP_URL` to the approved reachable HTTPS origin before printing production standees; never derive this origin from an untrusted Host header. Local Test currently uses `http://127.0.0.1:3001`. Coordinate collection is opt-in and client-only. Confirm camera/location behavior on supported real devices before release. Browser and permission fallbacks remain available.

QR generation uses [node-qrcode](https://github.com/soldair/node-qrcode). The progressive scanner follows the [BarcodeDetector API](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector), which requires capability detection, and nearby search uses [getCurrentPosition](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition) only after a user action. The test decoder is a dev-only dependency.

History export is authenticated, scoped and limited to 5,000 rows. It neutralizes spreadsheet formula prefixes. Partner statements and filtered exports include paid amounts and signed adjustments. Live reconciliation remains unverified.

## Test delivery recovery

Apply migration 036 before using the new worker. Each worker pass processes up to 50 due jobs or expired leases. Claims persist for 30 seconds. A later pass counts an expired claim as an unsuccessful attempt and schedules backoff from recovery time. Delays are 1, 5 and 30 minutes, then 2, 6, 12 and 24 hours. Attempt eight ends automatic retry. Run the scheduler regularly to pick up due work.

In Administration → Deliveries, filter failures and inspect the attempt times, HTTP results and next run. Investigate the underlying issue before queuing a failed Upmind callback. Record the reason. This starts another eight-attempt cycle on the original job, retaining its reference, payload and history. Run `npm run worker` to process queued Test work. Old jobs have no attempt history before migration 036. A local acknowledgement leaves refund enforcement unconfirmed. Escalate unresolved or failed restrictions to billing. Never reissue a voucher to resolve delivery problems.

For rollback, stop new claims, wait for active workers to finish, and use the current worker to recover expired leases before reverting to a compatible build. Older workers cannot process leased jobs. Keep the additive table, original receipts and audit records.

## Receipt and settlement review

Compare the branch, reference, customer payment, bill and discount against private evidence. Dispute mismatches with a reason. Disputed receipts and requests for resubmission permit a replacement. Submitted, approved and rejected receipts cannot be replaced. Rejection leaves the settlement on hold. Review reasons stay internal. Reserve approved rows for one partner at a time and verify the totals. Test payment confirmation records the method, reference and server time. No transfer is made. New payments require dated proof. Legacy payments retain their original evidence status.

## Test transfer evidence and provider configuration

Run `npm run migrate`, `npm run build` and `npm start` for a configured installation. Migrations 037–039 add payment proofs, settlement adjustments and Test delivery settings. MySQL sessions use UTC. The entered transfer date is a Bangladesh calendar day between batch creation and today, separate from the time the payment was recorded. Only one new payment may use a given method and reference pair. Reconcile older records and uncertain responses before resubmitting. Legacy rows have no backfilled proof or date.

Only administrators may open a proof. Access is audited. Include both private receipts and proofs directories in the same protected backup as the database, and protect the external encryption key separately. During restore keep workers stopped and check file references, paid rows, adjustment sums, and queue state before enabling traffic. Preserve evidence until a retention schedule is approved. Review orphaned files after interruptions before removing anything.

Paid corrections change the displayed outstanding balance. They do not update the original redemption, payment or billing system. Resolve positive and negative balances manually with the billing team. Automated release of adjustments is disabled.

Changes to Test provider settings require an administrator who signed in within 15 minutes. Saved secrets use the environment encryption key. Blank credential fields retain existing secrets. Examples are illustrative, with no provider calls. For rollback preserve tables and private storage, pause payment writes and restore a compatible version that enforces the evidence requirement. Older versions can bypass proof controls.

## Templates and monitoring

Migration 040 adds revisioned Test templates. Settings → Example messages supports plain text with each displayed placeholder exactly once. Only fictional values are used in previews. Preview requests reject additional fields such as a recipient. Saving requires an administrator who signed in within 15 minutes. A concurrent edit causes a conflict. Reload and reconcile the text before resaving. Use default text, preview and save to restore the built-in wording. Queued jobs retain their rendered message and revision. Partner payment confirmations queue a dashboard link once per distinct partner member at a participating outlet. The message carries no payment proof or bank details. Upmind retains sole ownership of the ready email.

For a local scheduler run `node dist/server/check-operations.js` once per minute from the release directory with the runtime environment. Exit 0 means no warnings, 1 indicates attention is needed and 2 means the check could not run. The command prints only aggregate metrics. Route nonzero exits to the operator through the deployment monitoring service. No external alerting service has been configured.

- Investigate failed jobs in Administration → Deliveries. Check retry history before resending. Keep failed test records for audit. The integration suite intentionally creates failures. Never suppress failures on a production queue.
- Pending jobs at least five minutes past their due time and expired leases warrant a scheduler and DB check. Run the local worker after confirming Test mode. Escalate failed refund sync to billing.
- Investigate a missing or unwritable storage root immediately. Below 10% free space, check the persistent volume and expand capacity. Never remove evidence to clear a warning. Thresholds are initial local defaults.

## Isolated restore drill

With Node 22, Playwright Chromium and MySQL 8.4 binaries on PATH, run `npm run build` then `npm run test:restore` as an unprivileged local user. The drill starts a fresh socket-only server in a private temporary directory with classic TCP and MySQL X disabled. Its empty-password initialization is strictly for that isolated process. It does not read the project's database password or use the running database. It generates its own keys, fictional accounts and private storage.

The drill migrates, seeds, completes a browser redemption and simulated payment, drains the worker and waits for writers to exit. It dumps the source schema and copies both evidence directories, restores the pair to a second schema and root, reruns migrations, checks all table counts, hashes both images and the joined payment/callback ledger, and compares delivery state after two worker restarts. The restored operations check must be clean. Temporary data is removed on normal exit. This procedure is a rehearsal with temporary data only. Keep separate encrypted backups and keys for any deployed application.

Rollback for this change requires pausing writes and workers, retaining migration 040, and restoring a compatible application build that understands persisted jobs. Confirm the paid ledger and job keys before resuming. An older application may ignore configured templates and omit statement notifications. Verify behavior with an archived previous build on staging before rollout. Never replay payment actions as part of a restore.

## Rehearse compatible application rollback

Run `npm run build` and `npm run test:isolated` from the repository root with the prerequisites for the restore drill. The isolated command also runs the unit, MySQL and four browser suites in a temporary workspace with a separate regression schema. The usual individual database and browser commands still add fixtures and simulated failures to the configured Test database.

1. From a trusted, verified build run `npm run release:archive`. Retain the printed SHA-256 ID separately. The ignored directory `private/releases/<id>` contains compiled server and web assets, migration files and package manifests. Keep this directory private. It shares the installed Node dependencies and requires the same lockfile. It excludes uploaded files, database data, environment files and keys.
2. Build the new candidate, then run `npm run test:rollback -- <id>` with the earlier ID. The command rejects altered archives, identical builds and changes to migrations or the lockfile. A digest checks integrity only. Use only trusted local builds. Rehearse dependency and schema changes separately.
3. The disposable server checks an empty schema returns 503, completes the restore drill and opens the previous app against the restored copy. It checks Test health, readiness, disabled demo access and exact dashboard HTML, script and stylesheet bytes. It runs the old worker once, then starts the candidate and runs its worker twice. Check the final success messages for both rollback and restore. No job should replay.
4. A staging rollback still requires a retained release with its own dependencies, protected configuration and matching backups. Pause traffic and workers, switch to that compatible release, check readiness, compare ledger, queue and evidence, then resume only after reconciliation. Keep migration 041 and disable the local demo shortcut on staging.

## Local email and SMS checks

From Admin → Settings, save fictional SMTP or SMS settings. Select **Check saved email locally** or **Check saved SMS locally**. Save any pending edits first. The check validates the saved fields, decrypts the credential and renders the current sign-in template with a fictional code. The result reports the sample length. It cannot establish whether a provider would accept the credential or deliver the message. The action adds no outbox entry and creates no login challenge.

The check requires an admin sign-in within 15 minutes. Settings saves and checks share a limit of 20 requests per administrator per hour. A stale revision requires a reload. If decryption fails after a restore, verify the matching Test encryption key before editing credentials. Successful checks record the channel, settings and template revisions and sample length in the audit trail. No credential or sample text is included.

Run `npm ci` with development dependencies and use OpenSSL with `req -addext` support on PATH. Run `npm run build` and `npm run test:isolated`. To exercise only the protocol fixtures, run `node --import tsx --test tests/providers.test.ts`. Tests create temporary certificates, verify the server name, use random credentials and bind only to IPv4 loopback. SMTP tests cover implicit TLS and STARTTLS. The HTTPS SMS fixture uses a fictional JSON format, bearer token and delivery key. The HTTPS callback fixture checks the existing signed Test envelope against a local receiver. These fixtures do not establish compatibility with any deployed service. The worker still uses the Test inbox and simulated Upmind receiver.

For rollback preserve the encryption key and existing settings, template and audit tables. No migration is needed. The test dependency lockfile changed. Use a trusted prior release with its own dependencies for staging rollback. The shared-dependency rehearsal rejects archives with different lockfiles.

## Migrations 042–048 and Test recovery

Build with `npm run build`. Pause the app and worker. For a local Test server using a Unix socket, `node scripts/backup-local.mjs` writes a private SQL dump and a copy of the configured storage tree, including banners, receipts and proofs. Confirm the completion marker. Protect this unencrypted local snapshot and maintain separate encrypted backups and key escrow. Run `npm run migrate`, restart the application and check readiness before resuming workers.

Preserve the new columns and states on rollback. A pre-042 application cannot interpret the new voucher controls, discounts and manual billing exclusions safely. Keep writes stopped until a compatible release is available. Reconcile all later activity before considering restoration of an older snapshot.

Admin → Settings supports separate local checks and sample actions. Samples always use fictional destinations and a sample sign-in code. The gateway endpoint is stored as metadata only. Never put an API key in its URL. The Test Inbox is restricted to direct loopback demo sessions and includes queued messages. Use a separate browser profile for customer login testing. Keep the demo shortcut disabled on shared hosts.

The worker schedules one expiry notice during the last 24 hours of voucher validity and one receipt reminder if no photo has arrived after 24 hours. Immediate redemption confirmations include the receipt link. Run the worker and operations monitor on a regular schedule. Historical failed Test fixtures remain visible and keep the operations check nonzero until reviewed. Never clear failed jobs merely to pass a release check.

## Voucher email in Test

Upmind v1 owns the ready email by default. For a local simulation with upstream mail disabled, set `TEST_VOUCHER_EMAIL_OWNER=app` and restart the Test server. Set `APP_URL` to the customer-facing origin. Check Administration → Integrations for the active sender. To restore v1 ownership, set the owner to `upmind` and restart. Changes affect future issuance only.

For a newly issued Upmind voucher, including a delayed approval, the app queues one local email in the issuance transaction. Search Administration → Inbox for `ready_voucher` or the invoice number using the local demo administrator. The worker delivers only to the local inbox. The message gives the offer, coupon, Bangladesh expiry and dashboard link. Customers sign in with the invoice email and a separate OTP. The coupon grants no access. Pending and rejected requests, manual grants and invoice replays create no new message.

Live delivery remains disabled. The v1 response omits the coupon code. Before launch agree either a versioned response with Upmind so it can send the coupon, or an app-owned sender with verified payment data and upstream mail disabled, including for approvals and retries.
