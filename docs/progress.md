# Development progress

Updated 2026-12-16 (Asia/Dhaka). **Working local Test milestone; the ten-phase roadmap is not complete. Live mode is locked.**

Latest local verification: production build, 27 unit and protocol tests, 17 MySQL scenarios and four Chromium suites passed, including transfer proof, partner statements and five responsive widths. Simulated QR scanning and camera cleanup also passed.

## Sources and environment

Read `hosting-vouchers/SKILL.md`, its bundled reference and the supplied root prompt. No applicable AGENTS.md or existing application stack was present. The separate private Upmind guide/published HMAC vector is still missing. Supplied private development resources, credentials and uploaded files are excluded from Git.

Verified Node 22.23.0 and npm 10.9.8. Installed MySQL 8.4.13.1 through Homebrew with explicit user authorization and started its local service. Provisioned a dedicated `campaign_test` database/user and randomized the fresh root password. Ignored private files hold recovery credentials; none were printed. Homebrew also installed/upgraded supporting libraries. MySQL connections use `/tmp/mysql.sock`. No Enhance host or real external integration has been accessed.

## Phase status

| Phase | Implemented and verified | Remaining |
| --- | --- | --- |
| 1 | React/TypeScript/Express, lockfile, scripts, .env template, fictional fixtures, controlled clock, local doubles; clean install/build and database restart persistence | Enhance runtime and scheduled-task availability |
| 2 | 50 checksummed MySQL migrations; invoice/voucher/redemption/allocation uniqueness; private storage; Test-only runtime; real DB concurrency tests | Enable and verify separate Live deployment resources only after release gates; workspace switching remains locked |
| 3 | Email/verified-phone OTP, verified contacts, collision review, invitation-scoped branch access, single-use challenges, persistent rate limits, CSRF/session rotation/logout, proxy-chain resolver, encrypted admin TOTP with replay prevention and audited offline recovery | Staging ingress checks, full threat/authorization review and support workflow for contact collision resolution remain |
| 4 | Fixed and capped percentage campaign editor, revision-safe updates, validity/terms/outlet snapshots, one automatic campaign, exact eligibility arithmetic, campaign create/state APIs | Campaign create/edit form and revision conflict protection implemented; date/partner filters and eligibility-policy agreement remain; independent billing evidence is unavailable in v1 |
| 5 | HMAC signature verification, authenticated idempotent issuance, pending review, admin approval/rejection, original offer/expiry responses, no raw code in v1 response | Private guide's HMAC vector and production Upmind replay/email agreement; broader HTTP status regression tests now pass |
| 6 | Mobile dashboards, branch details/PIN/shop-contact management, admin partner/branch creation, QR standees/scanner fallback, nearby/search branch picker, paginated/filtered history and CSV export | Mobile Safari/physical-camera checks, accessibility audit and larger data volume testing remain |
| 7 | Bound short-lived intents, explicit acknowledgement, server money totals, hashed cashier PIN or branch-member approval, atomic redemption/liability/outbox, idempotent confirmation | Offline/double-tap coverage, live SMS disclosure/privacy approval; rotation, expiry, inactive branches and changed-parameter rejection now tested |
| 8 | Durable local-only outbox, eight attempts with specified delays, local dedup receiver, lease recovery, attempt history, audited manual resend, retry/exhaustion DB tests | Real approved HTTPS transport/timeout/redirect behavior, real network failures and refund-enforcement confirmation |
| 9 | Private decoded/re-encoded receipt uploads, metadata removal, preview, progress, retry, controlled resubmission, authorization, admin review, receipt payout hold, atomic reservation/approval/cancellation/Test payment records; race/double-payment tests, dated proof, paid adjustments, receipt links and scoped statement totals | Retention decisions, cleanup jobs, adjustment settlement and external reconciliation |
| 10 | Test inbox, encrypted Test credentials, local settings checks, loopback SMTP and sample SMS tests, editable templates, monitoring, isolated regression suite, migration readiness, local MySQL restore and compatible build rollback | Provider transports, private guide vector, staging restore and prior-release rollback, Enhance validation and release review |

## Changes by area

- `server/`: API, config, database helpers, OTP/MFA/security, issuance, redemption, private receipts, admin review/payout APIs and local worker.
- `server/domain/`: integer money, eligibility and signed-original HMAC functions.
- `server/testing/`: fictional fixtures, in-process doubles, controlled clock.
- `migrations/`: domain records, private inbox, outbox and audit schema. Migrations use one SQL statement per file, checksummed and serialized by a database advisory lock.
- `web/src/`: mobile layouts and functional Test customer/partner/admin flows.
- `scripts/`: setup, migrations, idempotent seeds, local inbox, explicit admin MFA provisioning, persistence and browser checks.
- `tests/`: unit/security/API tests and real MySQL integration scenarios.
- `README.md`, `docs/operations.md`: actual setup/demo commands, local operations, rollback guidance and external release decisions.

## Initial milestone verification evidence

- `npm ci`: clean lockfile installation succeeded; npm reported zero vulnerabilities.
- `npm run build`: TypeScript and production frontend/backend builds passed.
- `npm test`: 17 tests passed (settlement, strict eligibility boundary, signature case/format, fail-closed mode/storage, fixtures, fake delivery, HTTP surface, proxy chains, RFC 6238 vectors, MFA replay/tamper).
- `npm run migrate`: all 25 migrations applied; rerun skipped unchanged migrations.
- `npm run seed`: two customer vouchers, two partners/four branches, admin and pending request persisted. Repeated seeds preserve existing records.
- `npm run test:db`: 4 integration scenarios passed. Eight competing issuances produce one voucher; competing intents produce one redemption/liability; duplicate delivery deduplicates; OTP cannot replay; CSRF/logout/ownership checks pass; retries wait one minute and exhaust after eight attempts; unapproved receipts block payouts; competing payout reservations produce one batch allocation; repeated payment confirmation and cancellation after payment fail.
- `npm run test:browser`: Chromium passed login at 320/375/390/768/1440 px without horizontal overflow, email OTP customer login, ৳400/৳500 redemption with ৳100 forfeiture, private receipt upload, admin email OTP + TOTP login and partner dashboard. Screenshots saved under `docs/screenshots/` and visually inspected. Safari and physical devices were not tested.
- `scripts/persistence-check.ts`: compared voucher IDs/states, redemption IDs/references/amounts and fictional fixture IDs before/after `brew services restart mysql@8.4`; all matched.
- Initial failures were fixed: missing CSS type declarations; tsx CLI IPC sandbox restrictions (scripts now use `node --import tsx`); no MySQL installation; TCP key retrieval requirement (local Unix socket selected); mismatched Chromium installation (downloaded required browser).

All delivery tests are simulations. No SMTP, SMS, external webhook, real payment, refund change, deployment, Git commit or remote push occurred.

## Next development work

See [the acceptance review](requirements-review.md). Continue Phase 10 with provider-specific sandbox checks when approved SMTP and SMS specifications are available, a rollback to an actual previous release on Enhance staging and ingress verification. Agree on proof retention and resolving outstanding adjustments before release. Phase 8 has in-memory and loopback HTTPS checks and still needs approved receiver configuration and staging verification. Phase 6 core outlet/PIN/contact and QR/proximity paths are implemented; device/a11y validation and richer reporting remain. Phase 3 local phone/invitation/MFA-recovery paths and Phase 4 campaign editor are implemented; staging ingress review and billing agreements remain external gates. Private-file denial and expiry-during-confirmation regressions now pass. Keep Live disabled until the remaining phases and external agreements are complete. Do not treat the Test milestone as production readiness.

Test/browser scenarios add uniquely named fictional rows to the dedicated Test database; they do not reset the database or consume the two seeded customer vouchers. The default admin fixture requires explicit MFA provisioning before use. `.env` points at Test and generated local secrets; no Live credentials exist.

## Resume session: Phase 3 and Phase 4 continuation

- Re-read the bundled skill, full roadmap and current code. Existing build, 17 unit/HTTP/security tests, four database scenarios and browser flow were verified. The sandbox initially denied loopback access; the approved test run passed. An approval-service usage-limit failure briefly blocked a later test; retry after the user's continue instruction succeeded.
- Added migrations 026–033. Migration 032 deliberately invalidates legacy Test sessions once, so every session has known authentication context. No voucher, redemption or financial record was reset.
- `server/contacts.ts`: authenticated phone binding after recent email verification, canonical Bangladesh number lookup, purpose-separated OTPs, single use, expiry/attempt limits and audit-only collision escalation. No phone from an invoice becomes trusted automatically.
- `server/auth.ts`: verified-phone login for customers/partners; email verification of invitation recipients before creating partner accounts or granting the invitation's branch memberships. Administrators remain email + TOTP only.
- `server/partner-admin.ts`: invite/revoke/manage branch access. Removing branch access invalidates sessions and pending invitations that could restore that access. No customer-to-partner role conversion is allowed.
- `scripts/provision-admin.ts`: explicit offline recovery with reason, encrypted secret rotation, session/OTP revocation and audit. Verified on a fictional administrator; no existing administrator was reset.
- `server/campaigns.ts`, `web/src/CampaignEditor.tsx`: campaign creation/editing, branch selection, issue dates, fixed BDT value, validity, automatic issuance selection and optimistic revision checks. Existing vouchers retain their original offer/value/terms/branches.
- `web/src/PhoneSettings.tsx`, `PartnerInvitations.tsx`: mobile forms for phone verification, invitation creation and access revocation; main login supports verified phones and invitation links.
- Browser checks exposed and fixed a 320 px signed-in header overflow and a form-loading race that could clear a newly entered campaign name.
- `npm run build`: passed. `npm run test:db`: **10 scenarios passed**, including original scenarios plus phone ownership/replay/expiry/collision, invitation/role/revocation boundaries, concurrent TOTP replay and audited recovery, campaign snapshot/revision/automatic-selection invariants, Upmind 201/200/202/400/401/409/422/429/503 behaviors and callback timeout after durable receipt.
- Database test files now run sequentially because each exercises a shared Test outbox with controlled future times; within-scenario concurrency tests remain concurrent. This avoids test-clock interference, not production locking.
- `npm run test:browser:phase3`: **passed** phone binding/login, admin invitation, recipient acceptance, campaign creation/update and partner layouts at 320/375/390/768/1440 px. Screenshots were saved and visually inspected. All OTPs, invitations and callbacks remain in local Test storage. No external communications, Live mode or deployment was enabled.

### Migration/rollback note for this session

New ALTER migrations are checksummed and forward-only. MySQL DDL auto-commits: if a process dies after an ALTER but before migration bookkeeping, inspect the actual columns/constraints and reconcile the recorded checksum before retrying. Do not blindly rerun or drop columns. Roll back application code only to a schema-compatible release; preserve the additive schema and all business records. Existing sessions are intentionally invalidated by migration 032 once.

Final preview refreshed at `http://127.0.0.1:3001`. Original Chromium customer redemption/receipt and admin/partner regressions passed again after the update. No Live integration or deployment was exercised.

## Resume session: Phase 6 partner operations and branch discovery

- Re-read the skill/roadmap, verified existing build, 17 unit checks, 10 DB scenarios and Phase 3–4 mobile flow before implementation. Preserved existing fictional data and all source changes.
- Added migrations 034–035 for optional paired branch coordinates, revision/contact-version fields and purpose-separated shop SMS verification challenges. Applied successfully to local MySQL.
- `server/outlets.ts`: scoped branch listing/details updates, optimistic edit revisions, hashed PIN rotation with recent authentication, phone verification with branch/user/version binding, expiry/attempt limits, and authenticated QR standee generation. Responses/audits never include raw PINs, PIN hashes or OTP digests. Old PINs fail immediately after rotation. Current shop contact stays active until its replacement is verified.
- `server/partner-admin.ts` / `PartnerSetup.tsx`: admin creation of partners and branches; new branch codes are randomly generated and contain no authorization secret. Team access is assigned separately through invitations.
- `OutletManagement.tsx`: partner/admin branch controls, active state, coordinates, PIN, shop contact, QR preview and print layout. Disabled form fields while a save is in flight to prevent a revision refresh from discarding newly entered PIN text.
- `BranchPicker.tsx`: eligible-branch search, manual branch codes, progressive QR scanning, explicit camera/location permission requests, unsupported/denied fallbacks, and distance sorting. Browser coordinates are kept only in component memory and never sent to the server. Nearby sorting does not select or override a branch. Only QR URLs from this app origin and the branch route are accepted. Camera streams are stopped on success/cancel/unmount.
- `server/history.ts` / `VisitHistory.tsx`: 20-row pages, invoice/reference/partner/branch search, Bangladesh-date filters, bill bands, receipt/payout states, and authenticated CSV exports limited to 5,000 rows. All queries apply customer ownership or branch membership before filters. CSV formula prefixes and embedded quotes are escaped.
- `server/redemption.ts`: shop notification includes customer name and only the last three digits of a verified customer phone (or a missing-verification label). Full phone disclosure remains disabled. Confirmation rejects unexpected fields; existing intents stay bound to their original branch and bill.
- Local `APP_URL` now matches the running preview (`http://127.0.0.1:3001`) so Test standees and generated links use the actual preview port. For deployment it must be the agreed public HTTPS origin.

### Verification

- `npm run build` and typecheck passed. Dependency installs are lockfile-pinned; npm reported zero vulnerabilities.
- `npm test`: **20 passed**. Added QR same-origin parsing, nearby-distance calculation and spreadsheet-safe CSV checks.
- `npm run test:db`: **11 scenarios passed**. New coverage includes cross-partner denial; stale branch edit rejection; coordinate validation; PIN rotation; shop-phone OTP ownership/replay/supersession; generated standee authorization; receipt file denial; voucher expiry/inactive branches during confirmation; history/filter/export ownership and invalid date ranges.
- `npm run test:browser:phase6`: passed admin partner/branch creation, scoped partner edits, PIN rotation, shop OTP, QR PNG decoding, print layout, deep link across login, location sorting without changing selection, denied-location/unsupported-camera fallback, layouts at 320/375/390/768/1440 px, and redemption with the rotated PIN. Simulated camera success also passed and the test confirmed that camera tracks stop after selection.
- Screenshots saved in `docs/screenshots/`; branch picker and print standee visually inspected. QR content decoded independently with the test-only jsQR library. Real camera hardware, geolocation precision, mobile Safari and external SMS remain unverified.
- No real email/SMS/webhook, payout, refund mutation, deployment or Live operation occurred. All new tests use fictional accounts/branches; seeded demo PINs were not changed.

### Rollback

Keep migrations 034–035 and business records. Stop the app/worker and restore a compatible build if needed. Do not drop contact challenges or reset vouchers. PIN/contact changes are audited; rotate or reverify them through the UI rather than editing hashes. Existing older application code can ignore the added nullable/defaulted columns.

Final Phase 6 regression: the original Chromium customer redemption/receipt/admin/partner flow and the Phase 3–4 phone/invitation/campaign flow passed again. The updated local preview is running on `http://127.0.0.1:3001`. Current totals: 20 unit/HTTP/security tests and 11 MySQL integration scenarios, plus three browser flow scripts. No migration in this session revoked existing sessions or changed seeded demo PINs.

## Resume session — Phase 8 and 9

Baseline build, 20 unit checks and 11 MySQL scenarios passed. Applied additive migration 036 for durable delivery attempts. Added worker lease recovery and admin callback inspection/resend. The concurrent-worker regression initially exposed a MySQL deadlock during claim. Restricted READ COMMITTED to the claim transaction and reran all 12 MySQL scenarios twice successfully. Local Test only.

- Phase 8 files include server/deliveries.ts, server/delivery-admin.ts, server/sql.ts, web/src/Deliveries.tsx and tests/upmind.integration.ts. Verified paired worker claims, lease expiry, exact delay boundaries, eight attempts, 401 handling, timeout after storage, admin and CSRF restrictions, unchanged payload, one audited resend under contention and retained history. The admin screen displays callback delivery and refund status independently.
- Phase 9 files include server/receipts.ts, server/admin.ts, web/src/ReceiptPanel.tsx, web/src/main.tsx and web/src/Admin.tsx. Added photo preview, progress, retry, current receipt status, replacement after dispute, settlement locking, admin comparison fields, single-partner totals, batch totals and simulated transfer confirmation. Admin sections now remount separately to avoid stale results across tabs.
- tests/outlets.integration.ts covers unauthorized status access, disputed replacement, concurrent uploads, competing reviews and blocked stale decisions. tests/db.integration.ts verifies two different administrators racing to reserve the same three redemptions. Bills of ৳400, ৳500 and ৳900 reconciled to ৳1,400 payable and ৳400 paid by customers.
- Repeated runs hit the shared loopback OTP throttle. Updated test fixtures to use fictional addresses through a temporary loopback proxy configuration and fresh partner accounts. No application rate limits changed. scripts/browser-check.ts now starts a temporary server with the built UI.
- Final checks passed — npm run build, npm test (20/20), npm run test:db (12/12), npm run test:browser, npm run test:browser:phase3 and npm run test:browser:phase6. Chromium covered upload interruption and retry, admin receipt and payout screens, and delivery history at 320, 375, 390, 768 and 1440 px. The manual resend race was exercised via HTTP. Mobile Safari, physical camera, external billing, communications, payment and deployment remain unverified.
- See docs/operations.md for recovery and rollback. Test preview on port 3001. Keep Live locked.

## Phase 9 continuation — transfer evidence and reconciliation

Verified baseline build, 20 unit checks and 12 MySQL scenarios. Existing paid batches have a recording timestamp but no transfer date or private proof. Preserve those historical records. Require proof and a Bangladesh calendar date for new Test payment confirmations. Record corrections as separate entries after payment.

Phase 9 checks passed with migrations 037 and 038. server/db.ts sets the MySQL session to UTC after the date boundary regression exposed a six-hour offset. server/payments.ts handles private proof, payment confirmation and adjustments. server/history.ts, VisitHistory.tsx, Admin.tsx and main.tsx support filtered partner statements and receipt links. The expanded Chromium flow confirmed the receipt link, upload retry, admin approval, proof submission and paid partner statement. Starting local-only Phase 10 configuration and inbox improvements.

### Phase 10 local settings and final verification

- Applied 039. server/settings.ts and DeliverySettings.tsx add administrator-only SMTP and SMS configuration, recent sign-in checks, revision conflicts, encrypted secret retention, redacted audits and fixed example messages. No provider connections. scripts/inbox.ts accepts an optional address to isolate active Test login codes. An unknown fixture returned no code.
- Passed npm run build, npm test (20/20), npm run test:db (13/13), npm run test:browser, npm run test:browser:phase3 and npm run test:browser:phase6. tests/settings.integration.ts rolls back fictional configuration changes. Database coverage also includes competing proof submissions, rejection of missing/invalid images, protected proof access, stale corrections, filtered totals, and original payment preservation. The browser checks include the receipt link in an authenticated customer session, payment proof and partner statement. Logged-out receipt link continuation and physical device behavior remain unverified.
- Restarted the Test preview on port 3001. See docs/operations.md for backup and rollback steps. The private API guide and published signature vector, real provider contracts, billing enforcement, retention schedule and Enhance staging verification remain outstanding. No external deliveries or funds moved.

## Phase 10 continuation — templates and isolated recovery

Baseline verified with npm run build, npm test (20), npm run test:db (13) and all three Chromium scripts. The existing settings screen has static examples. Add local template revisions and fixed-destination previews, then rehearse backup and recovery using disposable fictional records. Keep Live disabled and Upmind as sole ready-email sender.

### Phase 10 results

- Applied additive migration 040. server/templates.ts, server/admin.ts and web/src/DeliverySettings.tsx provide template validation, example previews, revision locking, recent administrator authentication and redacted audits. Login, contact, outlet, invitation, redemption and payment paths render messages before enqueue. The ready email remains upstream. No external endpoint was enabled.
- server/callback.ts and server/deliveries.ts build a JSON POST Request for a fictional HTTPS URL, set the specified user agent, reject redirects and use a ten-second abort signal. Only the in-memory receiver consumes it. Fixture controls are excluded from the HTTP body. Verified 500 then 200 at 60 seconds, unchanged signed payload, timeout after storage and deduplication. Actual TLS, redirect and network timeout behavior are unverified.
- scripts/browser-check.ts covers template preview validation at 320 px, scoped statement notification and receipt-link continuation through partner login. The historical logged-out link gap is now covered for an assigned partner.
- scripts/restore-drill.mjs passed twice on disposable local MySQL. The final drill matched 40 migration records, table counts, evidence hashes, payment and callback data. The restored ৳400 bill consumed the ৳500 voucher, paid ৳400 in Test, left ৳0 due and forfeited ৳100. Two worker restarts processed zero jobs and the restored monitoring check passed.
- Final npm run build, npm test (22/22), npm run test:db (15/15), npm run test:browser, npm run test:browser:phase3, npm run test:browser:phase6 and npm run test:restore passed. Test server restarted and /api/ready returned ready on port 3001.
- npm run check:operations exited 1 in the existing local Test database. All 46 failures matched deliberate fixture markers, comprising 29 retry exhaustion and 17 invalid signature jobs. Zero failed redemption-key jobs, expired leases or failed refund sync rows. Local storage was writable with 22% free. No records cleared or alerts suppressed.
- docs/operations.md covers thresholds, recovery and rollback. The previous release was unavailable for a full version rollback rehearsal. No real provider, private published HMAC vector, physical device, billing enforcement or Enhance environment was verified. Keep Live disabled.

## Local development sign-in

Enabled LOCAL_DEMO_ADMIN in the ignored local .env only. The example defaults to false. Migration 041 distinguishes direct local demo sessions from verified sessions. server/local-admin.ts and server/auth.ts restrict the shortcut to the seeded admin@example.test account on the configured Test loopback origin, reject proxy requests and check access again on each session use. web/src/main.tsx supports one click or email submission. Administrator privileges are available to anyone who can use this local preview. Never enable the flag on shared machines or deployments.

Verified build, npm test (22), npm run test:db (16), npm run test:browser and npm run test:browser:demo. Verified the restarted port 3001 server reports the shortcut enabled. No OTP or MFA enrollment was changed. To disable, set LOCAL_DEMO_ADMIN=false and restart. Before rolling back to an older build revoke all sessions whose auth_channel is local_admin, since older versions lack the session guard. Keep migration 041.

## Admin dashboard redesign

- Replaced the shared customer layout with the dedicated admin workspace in web/src/Admin.tsx, Dashboard.tsx, AdminShared.tsx, Records.tsx and admin.css. Added grouped navigation, mobile menu, bookmarkable sections, workload counts, date ranges, summary metrics, activity chart, receipt breakdown and recent redemptions. Inter and Lucide are bundled locally.
- server/overview.ts and server/admin.ts read Test aggregates and support database-wide search, status filtering and ten-row pages in the main directories. The original partner selector still uses the existing 200-row list endpoint. Customer records now exclude non-customer accounts. Receipt and payment actions have a per-record reason and expandable details. Partner directory, branch configuration and team access have separate views. Redemptions preserve existing filters and export. No schema or settlement changes.
- Build, 22 unit checks, 16 MySQL scenarios and four Chromium scripts passed (test:browser, test:browser:demo, test:browser:phase3, test:browser:phase6). The demo flow checks all 11 sections at 320, 390, 768 and 1280 px and the overview at additional widths through 1440 px. Verified the restarted local server on port 3001 through admin login, overview, customer search and logout. Screenshots in docs/screenshots. Physical mobile devices and Safari remain untested.
- Roll back server and frontend as a pair to a compatible build with migration 041 session checks. No Live changes.

## Green and white admin tables

- Updated the admin shell, charts and controls to dark green and white. AdminTable.tsx provides semantic desktop tables, mobile records, pagination and native modal dialogs. Records, partner invitations, delivery attempts, recent redemptions and the full Redemptions page share the table and dialog pattern. Payout selection moved to New payout.
- Redemptions.tsx and server/history.ts provide sortable pages, status selectors, advanced filters, full financial summaries, private receipt links, reference copy and filtered export. Customer names and receipt IDs are restricted to admins. Preserved independent partner/customer history. Short reference and Bengali text search now have MySQL regression coverage after a failed short-reference test revealed the invoice charset issue.
- Build, 22 unit tests, 16 MySQL scenarios and four Chromium flows passed. Verified detail dialogs, filtered search, sorting, mobile layout and receipt/payout workflows. Restarted Test on port 3001 and checked the displayed short reference against the same record. Screenshots in docs/screenshots/redemptions-desktop.png, redemptions-mobile.png and redemption-details.png. Physical devices and Safari remain unverified. No schema changes. Restore a compatible server and web build together for rollback.

## Phase 10 local rollback and test isolation, 2026-12-16

The baseline build, 22 unit tests, 16 database tests and four browser suites passed. No earlier Git release was available. Preserved the pre-change build locally before updating readiness. The initial regression run used the configured Test database. Existing synthetic records and alerts were left intact.

- Added migration checks in `server/readiness.ts` and `server/app.ts` with HTTP regressions in `tests/http.test.ts`. The preview restarted successfully on port 3001 with readiness healthy, local sign-in enabled and Live locked.
- Added `scripts/archive-release.mjs`, `scripts/release.mjs` and `scripts/release-smoke.mjs`. Extended `scripts/restore-drill.mjs`, package commands, README and the operations guide. Invalid archive paths and identical builds were rejected.
- `npm run build` and `npm run test:isolated` passed with 23 unit tests, 16 database scenarios and four Chromium suites including five viewport widths. Isolated runs use temporary data, recovery files and screenshots.
- `npm run test:rollback -- 38ad6272f41c1be65282991a5d24dc8459709c60b290bfcf55fda89f05e0495d` passed on a disposable MySQL instance. Both builds loaded the dashboard with demo access disabled. All 41 migration records, table counts, two image hashes, payment and callback details and delivery states matched. The ৳500 voucher settled ৳400 with zero due and ৳100 forfeited. The archived worker and both candidate worker restarts processed zero jobs. The restored operations check had no alerts.
- This exercise shares one dependency installation and schema. Still required are an actual retained staging release, Enhance access, approved provider contracts and the private Upmind guide. No real messages, callbacks, payments or deployment occurred.

## Phase 10 local provider and callback checks, 2026-12-16

Verified the baseline with the build, 23 unit tests, 16 database scenarios, four Chromium suites and a disposable restore. The separate Upmind guide, provider contracts and Enhance staging access remain unavailable.

- Updated `server/settings.ts`, `server/provider-check.ts`, `server/templates.ts` and `web/src/DeliverySettings.tsx`. Admin checks validate saved configuration, open the encrypted Test credential, render the saved sign-in template and record a redacted success audit. The action accepts only channel and revision and uses no external connection.
- Added development-only SMTP packages and types in the package manifests. Added `tests/loopback.ts`, `tests/providers.test.ts` and `tests/callback-network.integration.ts`. Local TLS and STARTTLS accepted a fictional login and rejected incorrect authentication. The sample SMS receiver accepted one delivery across a 503 and 202 retry. The HTTPS callback fixture blocked a redirect, rejected a bad signature and stored two valid submissions once. No deployed endpoint was contacted.
- Extended settings and outlet integration tests, browser checks and the restore drill. Fixed a stalled SMTP listener and corrected an unrelated template audit count accidentally changed during test editing. The final `npm run build && npm run test:isolated` passed 26 unit and protocol tests, 17 MySQL scenarios and four Chromium suites. Both saved-settings actions ran at 320 pixels. The restore matched encrypted settings, 41 migrations, file hashes, the ৳400 settlement against ৳500, callback and queue. Two worker restarts processed zero jobs.
- Updated README and operations instructions. Restarted the loopback preview and verified readiness, demo availability and Live lock. No migration was required. The previous rollback archive has a different dependency lockfile, so the shared-dependency rollback was not repeated. A staging rehearsal with independent dependencies is still required.

## Development request review · 16 December 2026

Reviewed all 17 sections of the attached development request, the local skill and roadmap, prior implementation and migrations. See [requirements review](requirements-review.md) for the acceptance matrix, implementation choices and outstanding decisions.

- Implemented admin voucher grant, revoke and expire operations, customer name corrections, partner profile payouts, date selection, reports, guarded local Test Inbox, integrations and direct outlet navigation. Added admin-only contact and voucher fields to redemption details, filtering and export. Partner history omits those fields.
- Added banner uploads with authenticated customer reads, descriptions, percentage caps and payment threshold metadata, Dhaka dates, opening hours, nearby suggestions, auditable business-manager assignment, branch creation, expanded acknowledgement, separate rejection and resubmission, immediate confirmation links, scheduled reminders and fixed-recipient samples. Changes span the server and React modules, scripts and tests.
- Migrations 042–048 passed on disposable schemas and were applied locally after stopping the preview and running `node scripts/backup-local.mjs`. Private SQL and file snapshot retained in ignored storage. Resolved an initial timestamp column collision and a concurrent grant replay visibility race. Manual grants use a separate Test namespace with no Upmind callback.
- `npm run build`, `npm run test:isolated` and `npm run test:rollback -- e7b7ab7e26ae224305dd3c3d38a4665d57b957eda493a6380e6b761eed44068b` passed. Verified 27 unit/protocol tests, 17 MySQL scenarios, four Chromium suites, 48 migrations, two evidence hashes, restored ledger and callback, and zero worker replays. The rollback used a compatible local build with the same schema and dependencies. Also checked six screens on the running preview at widths 320, 390, 768 and 1440.
- Local operations initially reported overdue jobs and 60 historical failures. `npm run worker` processed 31 local jobs. The subsequent operations check reported zero overdue seconds, expired leases and failed refunds, but returned nonzero for the 60 retained failures. Aggregate checks showed 36 injected email failures and 24 Upmind jobs with fixture keys. No Live switch, real messages, transfers or refund actions were enabled.

## Workflow clarification and rollback

The coffee code example describes the desired workflow within the existing campaign. Removed the separate shop manager, code issuance and redemption routes, SMS adapter, UI, configuration and feature tests. Retained applied migrations 049 and 050 under the forward-only migration policy. Both unused tables and the separate SMS queue contained zero records. Campaign partners, outlets, vouchers and settlements remain unchanged.

Verified the build and isolated suite with 27 unit and protocol tests, 17 database scenarios, four Chromium suites and a successful restore. The removed endpoints returned 404. The dashboard and branch QR routes returned 200. The original flow uses customer login, eligible branches, bill entry, acknowledgement and cashier confirmation. SMS stays local in Test.

## Customer email after Upmind issuance

Enabled app-owned email simulation in this local Test workspace. The default v1 owner remains Upmind. Newly issued Upmind vouchers queue a single local ready email with the actual coupon, offer, Bangladesh expiry, dashboard link and separate OTP instructions. Approval uses the same transaction. Replays preserve the original voucher without queuing a duplicate. The v1 response and remaining login, outlet selection, redemption and settlement steps are unchanged.

Build and isolated restore passed with 27 unit and protocol tests, 17 database scenarios, four Chromium suites, 50 migrations and zero jobs on two worker restarts. Verified default sender suppression, local delivery, coupon and sign-in link in the inbox dialog, customer OTP, ৳400 against ৳500, receipt and settlement. Reloaded local preview and confirmed readiness and Test mode. No external mail sent. Live sender ownership and payment contract remain open as documented in operations.

## Customer dashboard and staff sign-in

Customer sign-in shows one OTP field. The staff page at /staff includes administrator MFA and the local demo admin shortcut. The customer dashboard presents branded coupon cards, redemption actions, a compact redemption history with receipt access and a contact profile. Verified phone numbers take priority over the labeled invoice number.

Verified the build, 27 unit and protocol tests, 17 database scenarios, four Chromium suites and the isolated restore. Customer checks covered widths of 320, 390, 768 and 1440 pixels, coupon redemption, receipt access from history and the invoice phone label. Reloaded the preview and verified the staff route and readiness.

## Outlet selection and cashier phone matching

Redemption groups branch QR scanning, branch code entry and nearby search in a responsive outlet picker. Location is requested on demand. The cashier preview shows the confirmation ID and the last four digits from the verified contact or the voucher invoice, labeled by source. Branch membership still controls partner access.

Build and isolated regression passed, including 27 unit and protocol tests, 17 database scenarios, four Chromium suites and restore. Browser tests covered five outlet-picker widths, simulated QR scanning, permission fallbacks and redemption. The local preview reported ready after reload.

## Cashier approval layout and phone reference

The customer and branch cashier see the full phone followed by the confirmation UUID. Staff can paste that reference or enter the UUID alone. A pasted phone must match the confirmation preview. Verified contact numbers take precedence over labeled invoice numbers. Approvals still use the existing scoped UUID endpoint.

The redeem panel fills its dashboard container. Manual branch entry uses one row. Cashier approval groups the bill, discount and customer payment, displays the reference and expiry together, and gives PIN entry its own area. Verified the build, 27 unit and protocol tests, 17 database scenarios, four browser suites and isolated restore. Approval fit 320, 390, 768 and 1440 pixel viewports. Local preview readiness passed.

## Branch redemption queues and POS receipt codes

Migration 051 assigns a unique numeric sequence to each voucher, including existing records. Its base-36 display starts at four characters after HC- and expands as needed. New voucher emails use that code. Existing vouchers retain their original code in details. The customer, branch queue, verified shop SMS, redemption history and receipt view share the POS code. Cashiers enter it in the shop's POS receipt field manually.

Pending requests appear under the cashier's assigned active branches. Queues refresh every five seconds. A new request for the same voucher supersedes earlier requests. Shop SMS and the intent are saved in the same transaction. Customer screens detect partner approval and open the matching receipt. Test delivery stays local.

Verified the build, 27 unit and protocol tests, 17 database scenarios, four Chromium suites and a restore with 51 migrations. Two separate browser sessions exercised customer request, partner review and approval, and matching receipt codes. Branch-scope tests covered an unrelated partner and a customer. Applied migration 051 to the local Test preview and verified readiness.

## Dashboard navigation and copy

Customers open on Vouchers and can switch to Redemptions or Profile. Partners open on Pending redemptions and can switch to Statement, Branches or Profile. Each section has a bookmarkable URL. Staff sign-out returns to staff sign-in. The admin sidebar groups campaign operations, people and branches, redemption and settlement, and system administration. The overview links to the four work queues with their current counts.

Used the local unslop skill for sign-in and receipt copy. The build passed along with 27 unit and protocol tests, 17 database scenarios, four Chromium suites and the restore drill. The local preview served the updated build.

## Admin partner directory

Partners now has three bookmarkable views. Directory lists businesses and opens Add partner in a dialog. Branches lists locations with search and pagination. Select a row to edit its settings or choose Add branch to register a location. The branch form preselects the business just created in the directory. Team access lists invitations and branch memberships, with a separate invitation dialog. The old Outlets link opens Branches.

Verified partner creation, default partner selection, branch creation, the old Outlets link, branch editing and invitations in Chromium. Build, 44 automated tests, four browser suites and restore passed. Reloaded the local preview.

## Partner profiles and branch contacts

Administrators can register a partner and its first branch together. Selecting the partner shows its branch names, addresses, generated codes, status and administrator contacts. Edits and confirmed removals run through the partner record. Removal archives the directory entry and closes affected branches to redemption while retaining historical records. Contact details are stored separately from verified login and shop SMS numbers. Explicit invitations grant access after email verification. The branch editor no longer asks for hours or coordinates. Existing coordinates remain available for nearby search.

Applied migrations 052–054 in Test. Verified creation, edits, scoped removal, second-branch creation through the profile and the simplified branch editor. The build, 27 unit and protocol tests, 17 database scenarios, four Chromium suites and restore passed. Local readiness passed.

## Browsing large partner directories

Each partner opens on a dedicated page with a bookmarkable link. Branch search covers name, address, code and administrator contact. Status filters and page sizes of 10, 25 and 50 keep long lists manageable. Single-record dialogs handle editing and removal. Partner invitations accept up to 200 assigned branches.

The isolated browser test used 100 locations and checked reload, filtering, pagination and editing on page two. Widths of 320, 390, 768 and 1440 pixels passed overflow checks. Build, 27 unit and protocol tests, 17 database scenarios, four browser suites and the restore drill passed. The local preview reported ready.

## Searchable branches and Enhance Test preparation

The redemption screen filters eligible branches by partner, name, code and address. Search results show locations and available distances. The shop SMS includes the short POS code, customer name and full verified number, with an explicitly unverified invoice fallback. The template preview uses fictional details.

Added setup:enhance, check:enhance and docs/enhance.md for campaign.eyhost.top. The build, 27 unit tests, 17 database scenarios, four Chromium suites and 54-migration restore passed. Enhance preflight passed against the isolated restored database. The separate local development queue reported 60 failed deliveries and overdue work. The subdomain did not resolve during verification. External delivery and hosted deployment remain unverified.

## Laravel migration · first staging check

Started feature/laravel-migration from 9515509. Existing web, server and SQL migrations remain unchanged. Laravel 13 under laravel/ uses Composer dependencies resolved for PHP 8.4. Only liveness, schema readiness and read-only voucher settlement verification are implemented. See [the staging runbook](../DEPLOYMENT.md). Continue serving all customer traffic from the existing application.

The Artisan campaign:verify command compares SQL migration checksums and recalculates original redemptions using the issued voucher's face and percentage. It does not approve receipts, trigger a payout or change a ledger entry. The disposable restore drill verifies a matching paid redemption with a SELECT-only account, rejects a one-poisha discrepancy and a corrupted checksum, then verifies the restored fixture again.

Local checks on PHP 8.5.3 included 12 PHPUnit tests with 29 assertions, Pint PSR-12, Composer audit, a clean no-dev install, platform checks and php artisan optimize. A loopback HTTP smoke test on the cached release returned 200 for health, 503 for readiness without DB credentials and 404 for private receipt access. The Node build and TypeScript checks passed.

Next, implement proxy-aware request handling, persistent limits and authenticated session parity, including testing the legacy staff password transition and OTP boundaries. Then move campaign and Upmind work, dashboard APIs, redemption, receipts, payout and delivery jobs in tested increments. Keep one writer per workflow. PHP 8.4 execution, the actual Enhance host, ingress, external providers, DevOps pipeline and production recovery remain unverified. No production release is approved.

The combined `npm run test:isolated -- --laravel` gate passed 32 Node unit tests, 18 database scenarios and all four Chromium suites after updating stale labels, partner login navigation and the branch eligibility assertion. Confirmed matching short POS codes in separate customer and cashier sessions. The restored database matched 56 migration records, table counts, two evidence hashes, the paid ledger and simulated callback. Two worker restarts processed zero jobs. Enhance Test preflight was local.

## Laravel migration · authentication and OTP

Implemented opt-in Test authentication under laravel/app/Services/Auth, the HTTP controllers and CampaignTest middleware. The existing React frontend, Express runtime and all 56 SQL migrations are unchanged. The default remains read-only. Review [the staging rehearsal](../DEPLOYMENT.md#opt-in-authentication-rehearsal) before enabling writes. Never use the existing site as the rehearsal database.

- Email and Bangladesh phone OTP, recent-email phone binding, invitation acceptance, admin TOTP and staff passwords now use the existing Test tables. Sessions preserve the Node cookie, token prefixes, eight-hour expiry and CSRF contract. Local demo login is restricted to the local environment. No Laravel endpoint sends real SMS or email.
- Requests resolve forwarded addresses only through configured proxy networks and use the same MySQL rate buckets as Node. Auth rejects production, Live delivery mode, missing Test secrets and cross-origin writes. The existing worker reads the private Test outbox. Keep one writer per route.
- Staff credentials remain unchanged. Native PHP hashes use password_verify. Legacy scrypt uses an optional isolated Python helper with stdin. The system Python on this Mac lacks hashlib.scrypt, so the successful drill used Python 3.11 on PATH. Verify the website PHP process can start this helper before moving staff login. Plan Argon2id provisioning and coordinated retirement of scrypt with staff management.
- Verification passed on PHP 8.5.3 and Node 22. TypeScript and the frontend build, PSR-12, 23 PHPUnit tests with 44 assertions, Composer audit, clean no-dev installation, cached Laravel routes and configuration all passed. The original Node MFA test now always changes the fixture byte.
- The combined isolated drill checks session rotation, logout, CSRF, password role separation, OTP cooldown, unknown accounts, replay, expiry, attempt exhaustion, MFA replay and Live-mode refusal. Three Chromium suites used Laravel for auth and Node for business routes, covering customer, partner and admin sign-in, invitation acceptance, phone binding, QR selection and cashier approval. The original 32 Node unit tests, 18 DB scenarios, four browser suites, 56-migration restore, evidence checks and worker restarts also passed.

Next implement campaign and eligibility parity with role and ownership checks, then Upmind issuance. Production remains blocked pending the remaining API and worker migration, real Enhance routing, PHP 8.4 confirmation, proxy and external-provider checks, DevOps release gates and QA approval.

## Laravel migration · campaigns, voucher eligibility and permissions

Implemented the Test campaign editor, branch selection, admin lists, private banners, customer voucher reads, manual grants, staff-only custom invoice exceptions, expiry and revocation. Session and CSRF checks precede admin writes. Campaign revisions and row locks protect edits and issuance. Existing React, Node business logic and the 56 SQL migrations remain unchanged.

The Upmind team sends signed invoice submissions to our existing POST path. Laravel makes no outbound billing calls. New invoice requests preserve original signed values, record eligibility as upstream attested and retain pending or rejected decisions on replay. The existing v1 data cannot establish payment amounts or status. Independent USD and BDT comparisons are covered by tests for future trusted evidence. Only one ready-email owner is enabled. See [the Test runbook](../DEPLOYMENT.md#campaigns-and-inbound-invoices) for route switches, private files, signing prerequisites and rollback.

Verified on PHP 8.5.3 with the React build, TypeScript, PSR-12, 35 PHPUnit tests and 60 assertions, clean no-dev Composer installation, dependency audit and 27 cached routes. The combined disposable MySQL drill exercised competing campaign edits and duplicate invoices across two PHP processes, signature errors, banner ownership, review-only approval, rejection, replay, manual issuance, session freshness and both email owners. Three Chromium suites used the migrated routes. The original runtime passed 32 unit tests, 18 DB scenarios and four Chromium suites. Restore matched the 56 migrations, evidence hashes, paid ledger and simulated callback.

Next migrate partner and branch operations and redemption behind the existing dashboards. Keep one writer per route. Live traffic, actual sender submissions, real delivery, PHP 8.4 and the Enhance proxy and private storage configuration still require staging verification.

## Laravel migration · partners, branches and redemption

Added opt-in Test routes for partner directories, branch publishing, team invitations and membership changes, manager access, phone OTP, PIN rotation, printable QR codes, cashier queues, customer requests and confirmation. Both approval paths lock the voucher and recheck authorization, expiry and terms. One transaction records the redemption, settlement hold, audit and Test messages. The customer, shop SMS and partner queue share the POS code. The shared PIN format allows Node rollback. The React app, Node business routes and 56 SQL migrations are unchanged.

The [Enhance runbook](../DEPLOYMENT.md#partner-branches-and-cashier-redemption) covers the disabled-by-default counter switch, Python scrypt, GD, route ownership, local MySQL grants and rollback. The billing submission endpoint remains inbound. The existing Test worker handles simulated events. No external delivery or deployment occurred.

Verified locally on PHP 8.5.3 and Node 22. TypeScript, frontend build, PSR-12, 44 PHPUnit tests with 73 assertions, clean no-dev install, Composer audit and 52 cached routes passed. Disposable MySQL tests covered branch isolation, manager permissions, session revocation, SMS content, superseded requests and competing PIN and cashier approval across two PHP servers. Exactly one redemption and one held settlement were recorded. A retry with the winning key returned the same result. Three Chromium suites exercised the migrated routes. The original runtime passed 32 unit tests, 18 database scenarios and four browser suites. Restore matched all 56 migrations, evidence hashes, paid ledger and simulated event.

Next migrate private receipts, verification and partner payouts. Keep Live disabled. Enhance PHP 8.4, proxy routing, PHP-FPM subprocess support, real device scanning, transport configuration and release approvals still need staging verification.

## Laravel migration · receipts, partner statements and payouts

Added 17 opt-in Test endpoints under `CAMPAIGN_FINANCE_ENABLED` for private evidence, review decisions, filtered visit history, reports, CSV export, payout eligibility, reservations, approval, cancellation, payment proof and compensating adjustments. A customer or assigned branch member can submit a receipt. Only the latest submitted receipt can be reviewed. Disputed receipts and resubmission requests allow replacement. Rejection retains the hold. Approving a receipt releases only the actual discount. Paid batches retain the original amount and proof.

The unchanged React dashboards use the existing API contracts. The Node application, local MySQL schema and worker remain compatible. The [Enhance runbook](../DEPLOYMENT.md#receipts-statements-and-test-payouts) covers shared private storage, grants, route ownership, Test payments and rollback. No live payment or external message was sent.

Verified on PHP 8.5.3 and Node 22 with TypeScript, frontend build, PSR-12, 54 PHPUnit tests and 83 assertions, clean no-dev installation, Composer audit and 69 cached routes. Two PHP processes competed on uploads, review, overlapping reservations, payment confirmation and adjustment keys in disposable MySQL. The three approved bills reconciled to ৳1,400 payable and ৳400 customer paid before corrections. A separate rejected bill remained held. Checks covered private file cleanup, access boundaries, cancellation, duplicate references, adjustment limits, partner notifications and filtered exports. Three Chromium suites exercised Laravel, including receipt retry, approval and payment proof. The original runtime passed 32 unit tests, 18 database scenarios and four browser suites. Restore verified 56 migrations, both evidence hashes, paid ledger, simulated event and two idle worker restarts.

Next migrate delivery settings, template management, Test inbox, reminders and background processing. Remaining admin routes and release checks still require parity review. Keep Live disabled pending PHP 8.4, real Enhance proxy, private file permissions, device uploads, external provider testing and release approvals.

## Laravel migration · delivery administration, Test jobs and MariaDB

MariaDB remains the Enhance database. The example environment uses Laravel's `mariadb` connection with PHP `pdo_mysql`. The Node bridge retains its existing connection format. Updated strict aggregate queries and JSON search for MariaDB. The 56 migration files, React frontend and Node runtime remain unchanged. Use `npm run test:mariadb` for isolated verification.

The delivery switch covers masked SMTP and SMS settings, encrypted secrets compatible with Node, local checks and idempotent samples, ten revisioned templates, delivery logs, attempts, retry controls and the local demo inbox. Optional staging checks authenticate SMTP with required TLS or request a BulkSMSBD balance. They default to disabled. Test jobs never send externally. The separate worker switch enables `php artisan campaign:deliver` for expiry and missing-receipt reminders, leased jobs, local delivery, simulated events and retry recovery. See [Enhance handover](../DEPLOYMENT.md#delivery-settings-and-test-worker) for grants, scheduling and rollback.

Verified with disposable MariaDB 11.8.10, PHP 8.5.3 and Node 22. The drill checked MariaDB restore and read-only reconciliation, all 56 migration checksums, evidence hashes, the paid ledger, simulated event and two idle worker restarts. Laravel passed local TLS and STARTTLS authentication checks, a mocked SMS balance check, direct inbox login and rejection of forwarded sessions. Settings and concurrent queue tests checked template races, blank credential edits, Node interoperability, sample and reminder deduplication, lease expiry, eight attempts, concurrent resend, suppression of external jobs and refusal of Live mode. Three Chromium suites ran with migrated routes. Node passed 32 unit tests, 18 DB scenarios and four browser suites. TypeScript, build, PSR-12, 64 PHPUnit tests with 95 assertions, clean no-dev installation, Composer audit and 86 cached routes passed.

Next review the remaining Node-only administration, staff access, overview, audit and operations routes. Check PHP 8.4, the actual Enhance MariaDB version, private site routing, filesystem permissions, scheduled tasks, provider credentials and release approvals before cutover. No external message, billing request, production database change or deployment occurred.

## Laravel migration · administration and reporting

Added ten Test API routes for analytics, overview, customer names, searchable customer, redemption and audit lists, and staff account management. Staff changes require a recent password session. The owner is protected, stale changes are rejected and revocation preserves financial and audit references. Added audit detail filtering, interactive Test owner setup and read-only operations monitoring. See [Enhance admin checks](../DEPLOYMENT.md#admin-dashboard-and-staff-access) for permissions, password compatibility and rollback. The admin switch defaults off. React and all 56 SQL migrations remain unchanged.

Verified on disposable MariaDB 11.8 and PHP 8.5.3. The Laravel browser adapter routed every API request to PHP. Three existing Chromium suites and the new dashboard, staff and audit suite passed. Contract checks covered Node dashboard parity at 24, 168 and 720 hours, concurrent edits, password compatibility, session invalidation, owner protection and audit history. The drill passed restore checks, 32 Node unit tests, 18 database scenarios and four Node browser suites. The build, PSR-12, 74 PHPUnit tests with 115 assertions, clean no-dev install, Composer audit and 96 cached routes passed.

Next rehearse serving the React build and routing the API on private Enhance staging. Verify PHP 8.4, MariaDB version, owner provisioning in a private terminal, password helper availability, proxy handling, scheduled jobs, recovery and remaining Node tooling before cutover. The unattended owner guard was tested. No hosted owner was provisioned and no Live deployment occurred.

## Laravel migration · standalone Enhance Test release

The existing campaign.eyhost.top hostname is the direct test target. No staging site is required. Follow [the direct Test guide](enhance-laravel.md) and use laravel/enhance.env.example. Keep the current database and release separate. Laravel serves the unchanged React build and deep links, initializes only a new empty local MariaDB Test schema, protects evidence outside the release and provides private owner and inbox commands. The hosted profile uses PHP Argon2id for new staff and branch PINs and a separate secure session cookie. No Node or Python runtime is needed on Enhance. The original application and compatibility drills remain available locally.

The first disposable MariaDB 11.8.10 drill passed all 56 migrations, repeat-initialization refusal, Test worker checks, restore, Laravel contracts and Chromium suites with all pages and API traffic served by PHP. Release verification follows with the extracted archive.

Release b300f84 passed npm run build:enhance and npm run test:mariadb with CAMPAIGN_RELEASE_ARCHIVE set to the extracted candidate's source archive. Verified the checksum, template key generation, PHP 8.5.3 dependency requirements, Composer audit and 104 cached routes. The unpacked PHP application initialized the disposable database and refused reuse, reconciled the ledger, ran the worker and operations checks, created a temporary owner through a pseudo-terminal and authenticated to the dashboard with a separate secure cookie. React paths and assets loaded and private files stayed inaccessible. Full regression results included four Laravel browser suites, 32 Node unit tests, 18 database tests, four original browser suites and restore reconciliation. PSR-12 and 78 PHPUnit tests with 133 assertions passed.

No change was made to the existing website or its data. Before switching, confirm the actual website PHP version and extensions, MariaDB version, proxy chain, allowed document root, backup recovery, cron and private paths. PHP 8.4, the interactive hosted inbox, mobile device cameras and actual Enhance traffic remain unverified. The archive is for isolated Test data only. No real delivery, billing or transfer was attempted.

## Enhance GitHub deployment

Added scripts/deploy-enhance.sh and [the GitHub setup guide](enhance-github.md) for the connected migration branch on campaign.eyhost.top. The first manual build can initialize a named, empty local MariaDB Test database. Normal builds only verify the existing schema and ledger. The script links a private persistent environment, checks the expected storage path, typechecks and builds React, installs production PHP dependencies and verifies cached Laravel settings. Enhance controls publication. Keep auto deploy off through the manual cutover.

Verified with npm run test:mariadb -- --enhance-github on disposable MariaDB 11.8.10. Two fresh release directories passed initialization and redeployment, preserved keys and private files and left the active symlink intact. The first drill exposed an inherited loopback APP_URL. The final script rejects conflicting settings by name and the isolated drill drops legacy test overrides. Checked refusal of production names, missing configuration, rebuilding the active directory and overwriting existing keys. PHP lint formatting and 78 PHPUnit tests with 133 assertions passed, along with 32 Node unit tests, 18 DB scenarios, eight browser suites and restore checks across 56 migrations.

Actual Enhance build PATH, PHP configuration, database privileges, trusted proxy networks, document root, worker transition and scheduled job still require manual verification. No domain or server changes were performed.

## Enhance client IP selection

Set CLIENT_IP_MODE=direct and leave TRUSTED_PROXY_CIDRS empty for a restricted direct-address test. Laravel uses normalized REMOTE_ADDR and ignores forwarded headers. Existing deployments default to proxy mode and keep the verified right-to-left chain. The Enhance build checks both settings before database initialization. The owner can compare /api/admin/client-ip on two networks. See [deployment and verification](enhance-github.md#choose-how-php-identifies-visitors).

Verified on PHP 8.5.3 and disposable MariaDB 11.8.10. Both direct-mode GitHub builds passed. The hosted HTTP drill checked owner access, no-store responses, direct and trusted proxy handling with different forwarded values and refusal of anonymous or non-owner access. PSR-12, 79 PHPUnit tests with 141 assertions, 105 routes, 32 Node unit tests, 18 database tests, eight browser suites and restore checks passed. No live domain, Cloudflare path or actual Enhance ingress was tested. Verify visitor IPs on independent networks before opening access.

## Enhance email and SMS delivery

The owner can enable real SMTP and BulkSMSBD sends on campaign.eyhost.top independently of the campaign's Test workspace. Both channels default to local. The [activation guide](enhance-delivery.md) covers provider checks, restricted and broad recipient lists, the Live switch and rollback. Existing local samples stay local. The worker checks mode, settings revisions and recipients before a single external attempt.

Verified with 81 PHPUnit tests, MariaDB 11.8.10, Chromium dashboard and workflow checks, restore drills, two Enhance builds, TLS and STARTTLS loopback tests and simulated BulkSMSBD balance and submission responses. The hosted drill covered owner switching, stale revisions, blocked recipients and cancellation. Real credentials, network access and receipt still require verification on the deployed site.

## SMS-only Live activation and independent dashboard limits

Live activation now checks saved, enabled providers against the revisions the owner confirmed. Missing SMTP stays local when SMS is configured. Changing an enabled provider requires Test mode. Provider probes, manual sends, settings saves, local previews and Live activation have independent limits with retry times. Switching back to Test remains available after reaching these delivery limits.

Verified the frontend build, PHP style, 81 PHPUnit tests and the hosted MariaDB drill. The drill checks SMS-only activation after throttled email probes, stale provider revisions, both channels, cancellation, the SMS POST fields, a simulated balance, error 1032 and submission code 202. No external credentials or paid sends were used. See [SMS-only activation and troubleshooting](enhance-delivery.md#sms-only-activation-and-troubleshooting).

## Upmind v2 and configurable payment threshold

Added a signed campaign rule lookup and a full-body timestamped paid-invoice request. The hosted v1 endpoint is disabled. Migration 057 adds optional Upmind IDs, paid cents, a retry fingerprint and a callback destination binding. The receiver uses a separate integration key and requires confirmed app-only voucher email ownership. Campaign thresholds can be set below or above USD 15. Staff can search by ID and resend an existing voucher by email or SMS with a reason. New enrolled invoices produce signed HTTPS redemption callbacks with retry tracking. See [Enhance upgrade and activation](upmind-enhance.md).

Verified with PHP style checks, 84 PHPUnit tests and 166 assertions, frontend build, 108 routes, two Enhance builds, a repeat-safe 056 upgrade, MariaDB restore with 57 migrations, 32 Node tests, 18 database tests and responsive Chromium workflows. The signed HTTP drill covered changed thresholds, boundary values, invalid signatures, stale timestamps, duplicate issuance, customer ID lookup, OTP login, resend authorization, redemption and a blocked post-redemption resend. An HTTP fake verified signed callback handling and a worker retry from 500 to 204. No live traffic, remote SMTP or SMS, real receiver, refund change or Upmind email suppression was verified. The private black-and-white PDF is excluded from Git.

## Enhance same-commit recovery

Enhance reused the active commit path during a manual deploy. The build stopped after the shared environment link and config cache were already missing. All three public endpoints returned 500. Prefer a fresh commit for recovery. Normal builds can now repopulate a recreated source-only checkout if its physical path matches the exact Git SHA under deploys. Existing runtime files, unexpected paths and active-directory migration commands remain guarded. The isolated pre-build tests passed with bash scripts/test-enhance-active.sh. Same-commit rebuilds may still interrupt traffic during checkout. Avoid clicking Deploy Now on the active SHA.

## Branding, receipts, administrator directory and message templates

Applied the supplied SVG to shared headers, admin navigation, voucher cards and printed branch standees. Added the copyright footer, centered sign-in, verified mobile label, itemized receipts and shared image picker. Settings now starts with a searchable staff directory for password-authenticated administrators. Removing access retains audit history and protects self and owner accounts. Live delivery tools separate provider tests from local previews. Added email and SMS template libraries with named versions, plain-text email subjects, variable insertion, preview and explicit activation. SMS OTP text remains fixed. Existing delivery_templates rows and revisions support these changes without a migration.

Verified the uploaded SVG matches the committed file, frontend build, PHP style and 84 PHPUnit tests, MariaDB restore, 32 Node tests, 18 database tests and the Chromium workflows. Tested administrator counts, search, removal and audit, named email activation and reload, SMS preview and actual queued voucher resends in disposable fixtures. Inspected mobile login and receipt screenshots and simulated Live settings at 320 and 1300 pixels. No external messages were sent. See [template instructions](enhance-delivery.md#email-and-sms-templates).

## Unsigned data collection

Added opt-in unsigned Test collection on the existing POST /api/integrations/upmind/v2/vouchers route, a bounded encrypted private inbox and super-admin search in Integrations. No new URL. Missing payment information and payments below $15 are accepted for collection. Either v2 authentication header keeps the signed path mandatory. Signed invoice and eligibility endpoints remain separate. See docs/upmind-enhance.md for activation and rollback. npm run build and PHPUnit passed (89 tests, 194 assertions). The POST test uses a rate-limit database double with campaign middleware excluded. Disabled and Live-mode gates were tested separately. No hosted deployment, sender replay or real customer data was tested.

## POST-only Upmind integration

Removed the public eligibility lookup and the redundant minimum from the admin integration response. Updated the counter contract, route regression tests, Enhance notes and private guide v2.1. Send customer data directly to the existing v2 POST URL. Signed vouchers still use the campaign threshold internally. Any sender that requires a successful preliminary lookup must update its flow before deployment.

Local checks passed with npm run build, 90 PHPUnit tests, Pint and npm run test:mariadb including the Laravel contracts, Chromium workflows and 57-migration restore. No hosted requests or changes to the original main-domain application.

## Authenticated customer sync

Added signed customer_sync on the existing v2 voucher POST URL. The super admin can distinguish signed records from public submissions. The signed body selects collection without requiring a payment or triggering issuance. Existing unsigned intake remains controlled by its own flag. Updated the private PDF to v2.2 and verified the private Node.js sender against the Laravel authenticator offline with a temporary key.

PHPUnit passed 90 tests with 199 assertions. Pint, npm run build and npm run test:mariadb passed, including changed and expired signatures, customer sync, invoice issuance, 32 Node tests, 18 database tests, browser workflows and the restore check. No customer data was transmitted. Sender confirmation and private key handoff remain external steps.

## Signed customer requests and bulk approval

Added SyncRequests, signed inbox ingestion and scheduled recovery of retained signed invoice records. Pending reviews are counted by the existing admin dashboard. Invoice identity conflicts, repeats and completed decisions cannot create duplicate approvals. Signed paid data can still update a pending customer sync. Added page selection, mobile confirmation, per-request audit reasons and one transaction for up to ten approvals. Manual sync approval requires an administrator to verify eligibility. No customer messages are queued during import. See docs/upmind-enhance.md for activation and pause instructions.

Passed npm run build, Pint, PHPUnit (90 tests and 199 assertions), npm run test:mariadb with disposable fixtures, two historical imports, conflict, role, rollback, repeated approval, payment threshold and Chromium bulk review at 375 pixels. The 57-migration restore passed. No hosted invoices were approved. Verify the first scheduled import in the Enhance worker log after deployment.

## Simplified Requests review

Requests shows invoice number, customer name, email, invoice phone, requested date and status. Search includes the submitted phone. The detail dialog displays the Upmind ID once. Pending decisions use Approve and Reject directly. Batch approvals keep the selected list and final approval button. Both flows retain audit events without requiring a reason or recording an eligibility attestation. Approval can issue a voucher and queue email immediately. No intake URL or database schema change.

Verified npm run build, Pint, 90 PHPUnit tests, the isolated MariaDB suite including signed single approvals and rejections, bulk approval, staff access, browser tests and restore of 57 migrations. Inspected local previews with fictional records at desktop and mobile sizes. No live decisions or messages.

## Approval email and SMS

Updated VoucherIssuer, InvoiceIntake and the batch decision response to queue both channels for campaign-managed approvals. The verified phone takes priority over a signed submission phone. An invalid, missing or conflicting number leaves email queued and reports the skipped SMS. Existing approvals, rejections and automatic issuance are unchanged.

Verified npm run build, Pint, PHPUnit (90 tests, 199 assertions) and npm run test:mariadb with isolated fixtures. Checked matching codes, destinations, duplicate and rejected decisions, absent and conflicting phones, preferred verified contact, mobile bulk counts and restore. No external messages or hosted approvals. Live provider receipt remains unverified.

## Centralized voucher issuance on Laravel

Vouchers → Issue voucher is the manual entry point. Enter recipient details or choose Issue another voucher to search by name, phone or email. Use a fresh invoice for every voucher. Custom invoices require an internal reason, a recent staff login, an eligible campaign and explicit confirmation. The invoice check directs pending v2 submissions to Requests and preserves the submitted contact details. The former Test grant route is disabled on Enhance. The Laravel dashboard uses POST /api/admin/vouchers/issue and /api/admin/vouchers/check-invoice. The external v2 POST contract and all 57 migrations remain unchanged.

Requests defaults to pending reviews. Issued requests link to their voucher. Customers shows account totals, voucher history and the name editor. Redemption records include the POS code and amount paid. Integrations keeps unsigned and missing-invoice records separate from the approval queue. Approvals queue delivery through the existing worker. Check Deliveries for provider results and any skipped channel in the approval response.

Verified the frontend build, Pint, PHPUnit (90 tests, 199 assertions), and the disposable MariaDB suite including individual and bulk notification checks, repeat issuance for one account, mobile browser coverage, receipt workflows and the restore drill. No external messages were sent during these checks.

## Coding standards and security review

Added DEVELOPMENT_GUIDELINES.md, an isolated ESLint and Prettier toolchain, GitHub quality checks and strict-type enforcement in Pint. Replaced most explicit TypeScript any annotations and documented the four remaining boundary exceptions. Moved delivery mode transactions into a service, added a delivery settings model with hidden credentials and moved standalone deployment PHP into Artisan. Updated Carbon to 3.17.0 after two Composer advisories.

Added a fresh CSP nonce per page for the compiled module and tightened CSRF and Upmind header validation without changing the external request contract. Existing invoice deduplication and retry behavior remain in place. No database migrations, proxy changes or production credential changes.

Local checks passed for type checking, ESLint, Prettier, build, Pint, PHPUnit (92 tests and 228 assertions), 32 Node tests, 18 database tests, Laravel and Chromium workflows, 57-migration restore and initial and repeat Enhance deployment rehearsals. Both npm dependency audits and the Composer audit reported no known advisories. No hosted tests or external deliveries were performed. GitHub CI execution and hosted security checks remain unverified until release.

## Partner sign-in and account lookup

Fast-forwarded to 736aa3a. Reused the existing staff-only membership phone endpoint for the verified branch contact flow. The administrator must select an accepted branch member and confirm personal ownership before granting mobile sign-in. Shop alerts remain independent. Added an exact-email account type check for recent staff sessions and super-admin initial password setup for existing non-reserved administrators only. No account merging, role changes or new database migrations.

Verified linked and unlinked OTP behavior, scoped branch controls, account type lookup, rejected cross-role password operations, session revocation, initial password and stale setup protection. The full isolated MariaDB and Chromium regression suite passed, including the 57-migration restore. No real account changes or external OTP delivery.

After deployment, GitHub Actions reported PKSA-xfng-ksst-nh51. Updated only league/commonmark from 2.11.1 to 2.12.0. Composer audit, Pint, 92 PHP tests and the full isolated MariaDB and browser suite passed again.

## Automatic partner contact OTP

Extended /partner to look up existing and new directory contacts on active branches. A partner administrator contact covers the partner’s active branches. A branch administrator or verified shop contact covers matching branches. Each code is scoped to the contact and current branch IDs. Sessions recheck those assignments. Existing personal login links take precedence. Branch management and PIN changes still require separate team permissions.

The first successful code creates or reuses a partner identity. Phone-only access uses an internal tel: identifier in the unique login field, without binding the phone to another person's email. Review shared numbers and replace or remove directory contacts when revoking access. No migration or new environment settings.

Tested two-branch isolation, email and SMS queues, changed contacts, replay rejection, receipt matching and shop OTP cashier approval with isolated MariaDB and Chromium. External SMS and email delivery were not exercised.

## User removal in Settings

Settings → Add Users now separates administrators, customers and partners. Exact-email lookup can open a filtered list. Customer and partner results use 25 rows per page. A super admin who recently signed in can confirm removal of a registered customer or partner. Active unexpired vouchers and matching independent branch or partner logins must be resolved first.

Removal frees the sign-in address, ends sessions, clears bound contacts and team assignments, invalidates outstanding codes and revokes pending invitations. The database retains the original user ID and historical invoices, vouchers, redemptions, settlements and audit records. Reusing an email creates a separate account without the previous history. Historical records can still contain personal data. No schema changes.

Verified customer and partner removal using temporary accounts, including stale and repeated requests, confirmation, role checks, CSRF, session revocation, active voucher protection, contact cleanup and audit. Chromium covered customer search and staff permissions.

## Customer removal and partner statements

Settings → Add Users again lists administrators only. The super admin can remove a customer from Customers → Customer details after confirmation. The customer removal endpoint rejects other roles. Active voucher and independent directory contact checks remain in place. Use Partners for business removal and Team access for removing branch assignments.

Partner statements use a responsive table with filtered totals and a detail dialog. The dialog includes billing, settlement, receipt status and receipt upload. Closing it retains the current filters and page. The customer redemption list remains unchanged.

Verified role boundaries and removal in isolated MariaDB, plus Chromium coverage for filtered statements, the transfer date, popup reference, close behavior and layout at 320, 390, 768 and 1280 pixels.

Updated egulias/email-validator from 4.0.5 to 4.0.7 following the CI audit. Composer audit, 92 PHP tests and the isolated MariaDB restore and browser suite passed again.

## Partner workspace redesign

Added a compact dark green header, responsive navigation and an approval queue grouped by branch. Cashiers can filter active branches, check the last refresh time in Dhaka, compare POS codes and phones, and confirm the transaction amounts in place. The statement, branch and profile screens share the workspace styling. The deployment rehearsal now consumes each asset response and checks its size.

The MariaDB restore drill and Chromium tests passed, including verified shop OTP, cashier review and two-session receipt matching. Checked queue screenshots at phone and desktop widths. Adjusted the narrowest bill layout after visual review.

The follow-up Composer audit flagged nette/utils. Updated it from 4.1.6 to 4.1.7. The Composer audit and 92 PHP tests passed.

### Partner statement and customer contact details

Partners can see the name, email and phone recorded on each redeemed invoice at their assigned branches. Shared shop logins have the same branch scope. The phone is invoice data and may be unverified. Partner CSV exports still exclude customer contact details and the private voucher code.

The statement shows all matching totals above a single search, Dhaka date and receipt or payout status selector. Search includes customer details, voucher POS code, invoice, reference, partner, branch and campaign. Laravel also matches formatted Bangladesh numbers, statuses, bills and payable amounts. The responsive table opens the statement and receipt dialog.

Passed frontend quality checks, production build, 92 PHP tests, 32 unit tests, 18 database tests and the isolated MariaDB restore and Laravel browser drill. Covered cross-branch search isolation, contact visibility, filtered results, private CSV fields and statement widths from 320 to 1280 pixels.
