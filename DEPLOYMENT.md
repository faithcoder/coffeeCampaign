# Coffee Campaign deployment

Follow [Development standards](DEVELOPMENT_GUIDELINES.md) before release. Run the frontend build before PHPUnit. The Enhance build uses `php artisan campaign:check-build` before linking shared settings and again with `--cached` after optimization. Keep HTML and API responses uncached and disable script rewriting. Check that two fresh page loads have different CSP nonces, each matching its own module script. Restore the previous release if the entry script fails to load. Do not weaken the script policy to recover a failed build.

For optional [live SMTP and BulkSMSBD delivery](docs/enhance-delivery.md), use the owner switch after setup. The default installation keeps messages local.

## Direct Enhance Test release

For campaign.eyhost.top use [direct GitHub deployment](docs/enhance-github.md) or [manual archive upload](docs/enhance-laravel.md). Neither needs a staging domain. The GitHub build runs in a fresh Enhance checkout. The archive build runs locally. Use the dedicated `enhance.env.example` template, a fresh MariaDB Test database and private storage. The sections below describe local checks and earlier optional migration rehearsals. Do not mix their environment settings with the direct release.

## Earlier migration rehearsals

Laravel defaults to **read-only staging checks** with two probes and an Artisan reconciliation command. Opt-in routes exercise authentication, campaign management, inbound voucher requests, partner operations, redemption, receipt verification, simulated payouts, local delivery, dashboard reporting and staff management against a writable, isolated Test database. Keep the frontend and any disabled API groups on Node. Hand over the worker separately using the steps below. Do not direct customer traffic, callbacks or production credentials to it.

## Validate a candidate

Use Node 22.12 or later in the 22 series, PHP 8.4 or 8.5 with `pdo_mysql` and GD (JPEG, PNG and WebP), Composer 2, local MariaDB 11.8 server and client utilities, OpenSSL, Playwright Chromium and Python 3 with hashlib.scrypt for legacy password and branch PIN compatibility. Run from a clean checkout with no production environment loaded.

```sh
python3 -I -c 'import hashlib; assert hasattr(hashlib, "scrypt")'
npm ci
npm run quality:install
npm run quality
npm run build
composer --working-dir=laravel install --no-interaction
(cd laravel && vendor/bin/pint --test app bootstrap/app.php bootstrap/providers.php config routes tests public/index.php artisan && vendor/bin/phpunit)
npm run test:mariadb
```

Put `mariadb-install-db`, `mariadbd`, `mariadb-dump` and `mariadb` on PATH for local testing. On macOS with versioned Homebrew binaries, use `export PATH="$(brew --prefix mariadb@11.8)/bin:$PATH"`. Run the drill on a development machine. It creates a new temporary data directory and never needs the Enhance database credentials.

The combined drill uses a disposable socket-only MariaDB instance, simulated messages and temporary evidence. It checks both matching and deliberately inconsistent data. Use the existing SQL migration files unchanged. Laravel has no schema-writing role here.

## Enhance setup for a private staging check

Use the existing local MariaDB service in Enhance. Verify `SELECT VERSION()` and InnoDB support. The tested engine is MariaDB 11.8.10. Set `DB_CONNECTION=mariadb`, `DB_HOST=127.0.0.1` and the panel's port, or set `DB_HOST=localhost` and the site's actual `DB_SOCKET`. Leave `DB_URL` empty. Both PHP CLI and PHP-FPM need the `pdo_mysql` extension for MariaDB. The Node client keeps its `mysql://` URL for the same MariaDB database. No second database engine, Docker container or data conversion is required.

1. Create a separate, access-restricted HTTPS website for staging. Confirm PHP 8.4 or 8.5 for web and CLI, Composer and local MariaDB access. Keep the existing production domain untouched. Restrict origin access and strip untrusted forwarding headers. Verify the actual proxy chain and distinct client limits before moving authenticated endpoints.
2. Provision a **fictional Test** database named `coffee_staging` from the existing app's 56 migrations and test data. Give the staging checker a separate account with only SELECT on this database. Confirm the schema name in Enhance. A prefixed or remote database will fail the current guard. Never point the checker at production.
3. Package the tracked `laravel/` and sibling `migrations/` directories, preserving their relative paths. Deploy into a versioned release directory over SSH. Set the website document root to the release's `laravel/public` only. Use the included Apache rewrite file or configure the server to route missing paths to `public/index.php`. Never expose the repository root.
4. From the release's Laravel directory, install dependencies and check the platform.

```sh
composer install --no-dev --prefer-dist --no-interaction --optimize-autoloader
composer check-platform-reqs --no-dev
```

5. On the first installation create a private environment file from `laravel/.env.example` outside the release, mode 600, and link it as `laravel/.env`. Set the HTTPS APP_URL, local DB credentials, APP_ENV=staging, APP_MODE=test and APP_DEBUG=false. Generate APP_KEY once with `php artisan key:generate` and retain it across releases. Keep storage and bootstrap/cache writable only by the website user. Do not attach production receipt storage, queues, mail, SMS or billing credentials.
6. Run the following as the website user. Never run Laravel migrations, workers, or scheduler for this check.

```sh
php artisan optimize
php artisan route:list
php artisan campaign:verify
```

7. Require a matching count against the known staging redemption count. An empty ledger cannot prove settlement parity. Publish only after verification. Check from an authorized staging client with STAGING_URL set to the HTTPS origin.

```sh
curl -fsS "$STAGING_URL/api/health"
curl -fsS "$STAGING_URL/api/ready"
```

Expect test mode with liveEnabled false and readiness status ready. Health checks process availability only. Readiness checks the migration manifest on disk against the database. A 503 calls for checking the environment, database grants, connectivity and migration checksums. Rebuild configuration after changing environment settings. If reconciliation fails, compare original voucher terms, discount, customer due, forfeiture and settlement entries on the isolated copy. Never edit financial records to make a check pass.

## Opt-in authentication rehearsal

Keep the read-only checker on its own credentials. Use a separate isolated Test site and local MariaDB instance for the following rehearsal. Never share accounts, cookies, signing secrets, encryption keys, data or workers with Live.

1. Prepare a fictional writable copy called `coffee_staging` with the same schema. Grant the Laravel account SELECT on required campaign tables, INSERT on audit_events and delivery_outbox, SELECT/INSERT/UPDATE on rate_limits, users, contacts, memberships and both OTP challenge tables, UPDATE on partner_invitations and admin_mfa, and SELECT/INSERT/DELETE on sessions. No schema privileges are required. Keep the original Test worker in local-only mode with outbound transports disabled.
2. Set `APP_ENV=staging`, `APP_MODE=test`, `APP_DEBUG=false`, the exact HTTPS origin in `APP_URL` without a trailing slash, and `CAMPAIGN_AUTH_ENABLED=true`. Supply the same Test signing secret (at least 32 characters) and Test encryption key (64 lowercase hex characters) as the Test Node service. Keep `TEST_ADMIN_MFA_REQUIRED=true` and `LOCAL_DEMO_ADMIN=false`. Laravel denies auth when the database delivery switch is Live. Its queued OTPs have no external transport.
3. See [the direct and proxy IP modes](docs/enhance-github.md#choose-how-php-identifies-visitors). For proxy mode set `TRUSTED_PROXY_CIDRS` to comma-separated verified proxy networks only. Confirm the ingress cleans forwarded headers and appends the client chain. Check two clients behind Cloudflare, direct-origin restrictions and distinct rate limits. Missing trust settings use the socket peer. Never trust all IPs.
4. Existing scrypt accounts require `LEGACY_SCRYPT_ENABLED=true`, Python on the PHP worker PATH with the scrypt support tested above, and permission to start a subprocess. Verify this inside the website account. The temporary helper receives credentials on stdin. PHP verifies native bcrypt and Argon2 hashes directly. Existing credentials are left unchanged to preserve Node rollback. Plan a coordinated password transition before retiring the legacy service. Keep password routes on Node if the helper is unavailable.
5. Run `php artisan optimize` after configuration changes. On a private single-origin staging gateway, route only the exact auth and contact paths in [Laravel routes](laravel/routes/api.php), including `/api/me` and `/api/logout`, to PHP. Preserve methods, Origin, cookies and CSRF headers. Keep the frontend and all remaining application routes on Node. Do not publish the test adapter in scripts/browser-app.ts. If path routing is unavailable, use the local combined drill and defer website integration.
6. Verify sign-in using the restricted Test inbox, partner invitation acceptance, recent-email phone binding, admin MFA, CSRF rejection and logout. Confirm the session opens the existing dashboard and that failed or expired OTPs do not. A successful readiness probe alone only establishes schema compatibility.

To roll back authentication, pause sign-ins, route all auth paths back to the original Test release, disable `CAMPAIGN_AUTH_ENABLED`, rebuild cached configuration and verify login, session expiry and logout. Discard the disposable fixture database after the rehearsal. Do not restore an older ledger over active writes.

## Campaigns and inbound invoices

The billing team sends an HTTPS JSON POST to `/api/integrations/upmind/vouchers`. Laravel receives submissions. It never polls billing, requests a payment or changes an invoice. Use the agreed private v1 signing instructions and unique Test credentials. Keep signed originals, secrets and personal information out of logs and release tickets.

### Test routing

Use a private staging gateway and the isolated writable database from the authentication rehearsal. Keep each route on exactly one backend. Existing Test authentication must work for browser routes. The incoming server request uses its own signature without browser cookies.

| Switch | Scope | Default |
| --- | --- | --- |
| `CAMPAIGN_MANAGEMENT_ENABLED` | Enables the migrated admin and customer routes when Laravel Test authentication is enabled | false |
| `INVOICE_INTAKE_ENABLED` | Enables only the signed inbound POST, independently of browser login | false |
| `TEST_UPMIND_REVIEW_ONLY` | Holds all new signed invoices for admin review even with an active automatic campaign | false |
| `TEST_VOUCHER_EMAIL_OWNER` | Exactly one sender for automatic and approved inbound requests. Choose `upmind` or `app` | upmind |

1. Keep `APP_MODE=test`, `APP_DEBUG=false`, the database delivery mode in Test and all outbound providers disabled. Set the public Test dashboard origin in `APP_URL`. Use the same Test signing secret as the sender. No external billing URL or API token is needed.
2. Add SELECT on campaign, outlet, invoice, voucher, user and contact tables, INSERT and UPDATE on campaigns, users, invoice_requests and vouchers, INSERT and DELETE on campaign_outlets, and INSERT on voucher_outlets. Retain the rehearsal privileges on audit_events, delivery_outbox, sessions and rate_limits. No new schema or DDL grants are required.
3. Provide private persistent storage outside the document root. Link Laravel's `storage/app/private/banners` to the existing Test banners directory when sharing a Test dataset. Verify PHP GD supports all three formats, enable EXIF for JPEG orientation and allow 10 MiB uploads plus multipart overhead. Budget PHP memory for decoding up to 25 megapixels. Only the owning voucher account may read a banner through the application.
4. Enable the required switches, rebuild cached configuration with `php artisan optimize` and inspect `php artisan route:list`. Forward only the exact method and path combinations in [routes/api.php](laravel/routes/api.php). The campaign switch covers GET on `/api/admin/partner-outlets`. Keep branch writes on Node until the separate counter rehearsal below. Forward JSON bodies unchanged and preserve multipart boundaries for banner uploads. Use the same HTTPS origin for the browser and API.
5. Check admin create, edit, state change and stale-revision rejection. Check that partners cannot edit campaigns, users see only their own vouchers, and custom invoice exceptions require a recent password-authenticated administrator and an audit reason. The API limits issuance, expiry and revocation to recent admin sessions. Confirm previously issued terms, value, percentage and expiry after an edit.
6. Use a fictional eligible invoice for the signed POST. Expect 201 on first issuance, 200 with the original offer and expiry on retry, and 409 for another signed customer on the same invoice. A paused, missing, out-of-window or branchless automatic campaign produces 202. Repeating a pending request cannot approve it. Approve or reject it in Requests and repeat the POST to verify the final result. Inspect the private inbox and audit outcomes. The combined drill exercises two PHP processes against the same disposable database.

### Eligibility and email ownership

The sender must confirm full payment strictly above USD 15 or its agreed BDT equivalent before submission. The current signed contract contains no trusted amount, currency, exchange rate or payment status. Store the decision as upstream attested. Additional JSON fields cannot establish verified payment. Names and phone numbers are unverified. Only the invoice number and original email are signed. The independent amount comparison is tested with integer minor units and rational exchange rates but is not applied to v1 submissions. Higher campaign thresholds require manual review.

With `upmind`, the app queues no automatic ready email. The sender must replay an approved pending submission and prevent duplicate email. With `app`, first disable sender mail. The Test outbox receives one ready message with the voucher code and dashboard URL. Set both systems to suppress external delivery during rehearsals.

### Campaign rollback

Pause submissions and campaign edits. Save a paired database and private-storage backup. Reconcile invoice IDs, issued voucher codes and outbox keys before routing back. Disable the two Laravel switches, rebuild cached configuration and return the affected routes to the compatible Node release. Keep the same email owner. Retry the same invoice number and email for an uncertain result. Never erase a successful issuance or replay a payout during rollback.

## Partner branches and cashier redemption

Use the isolated Test site described above. Keep `CAMPAIGN_COUNTER_ENABLED=false` until these checks pass.

1. Retain the authentication and campaign grants. Include SELECT on the tables below, delivery_templates and delivery_outbox. Add INSERT and UPDATE on partners, outlets, partner_invitations, outlet_phone_challenges and redemption_intents, INSERT on invitation_outlets, redemptions and settlement_entries, and DELETE on memberships. Use InnoDB. Keep a single Test worker with simulated delivery.
2. Verify GD PNG output and run `python3 -I -c "import hashlib; assert callable(hashlib.scrypt)"` under the website account. PHP-FPM needs the same Python on its PATH and permission to run subprocesses. Keep the release's `laravel/tools` outside the document root. PIN creation and verification retain Node-compatible scrypt credentials regardless of the legacy password switch. If the helper cannot run, keep the entire counter group on Node.
3. Set `CAMPAIGN_COUNTER_ENABLED=true` with Test authentication and campaign management enabled. Rebuild the cache with `php artisan optimize`. Forward the exact methods and paths in [counter.php](laravel/routes/counter.php) under `/api` together. Keep React paths including `/r/{code}` on the existing site. Forward only GET on `/api/redemptions` from that route family. Leave receipt uploads, review, reporting and payouts on Node until the finance rehearsal below. Keep the Node worker until the separate handover below. Never let both services handle a single write.
4. Create a fictional partner and publish a branch. Test manager assignment, invitation acceptance, access removal, phone verification and PIN rotation. Print a QR code and verify it opens the configured HTTPS origin on a phone. Test branch search and manual entry with camera access denied.
5. Request a ৳400 bill against a ৳500 voucher. Compare the short code on both screens and the simulated shop SMS. Confirm that another branch cannot read or approve it. Try a superseded request, then approve once by PIN or assigned cashier. Expect one redemption, ৳100 forfeited, ৳0 due and a ৳400 settlement held for evidence approval. Confirm one success message and, for an inbound invoice, one local simulated event. No external billing call occurs.

For rollback, pause branch edits and new redemption requests. Let outstanding requests complete or expire for five minutes, then pause approvals and reconcile voucher state, redemption IDs, settlement entries and outbox keys. Return the full group to Node, disable the counter flag and refresh cached configuration. Check PIN compatibility, queue visibility and history before resuming. Preserve completed transactions.

## Receipts, statements and Test payouts

The finance routes default to disabled. Rehearse on the writable Test site only. Keep simulated delivery and the existing Test worker. No bank or payment provider is invoked.

1. Pause writes and back up MariaDB and private storage together. Verify the existing 56 migrations including proof and allocation uniqueness. Retain the preceding grants. Add SELECT on receipts, settlement_entries, payout_batches, payout_items, payment_proofs and settlement_adjustments. Add INSERT on receipts, payout_batches, payout_items, payment_proofs and settlement_adjustments, UPDATE on receipts, settlement_entries and payout_batches, and DELETE on payout_items. Keep audit and outbox INSERT access.
2. Point Laravel's `storage/app/private` and Node's `TEST_STORAGE_ROOT` at the same persistent **Test** directory outside both document roots. Preserve existing banners, receipts and proofs. Run both services under the same site account with private directories (0700) and files (0600). Verify that static requests cannot retrieve evidence. Include the database, receipts, proofs and banners in one protected backup. Preserve evidence pending retention approval. See [operations](docs/operations.md#receipt-and-settlement-review).
3. Verify GD JPEG, PNG and WebP support and EXIF under PHP-FPM. Allow a 10 MiB file plus multipart overhead at PHP and the proxy. Set `upload_max_filesize=10M`, `post_max_size=12M` and sufficient memory for a 25 megapixel source. Disable proxy caching of authenticated routes. Check free disk space and upload temporary storage.
4. Enable `CAMPAIGN_FINANCE_ENABLED=true` alongside Test authentication. Rebuild cached configuration and check all 105 routes. Route the exact methods and paths in [finance.php](laravel/routes/finance.php) under `/api` as one group. Preserve cookies, CSRF, origin and multipart boundaries. Keep the same React site. Check one existing private receipt and a new phone upload. Verify a different branch cannot read either. Confirm only an administrator can open a transfer proof.
5. Check receipt approval, dispute, resubmission and rejection. Compare bill, discount, reference and branch. Only approval releases a hold. With ৳500 vouchers and approved bills of ৳400, ৳500 and ৳900, expect ৳1,400 payable, ৳400 customer paid and ৳100 forfeited. Check the filtered report and partner CSV. Reserve for one partner, cancel with a reason, reserve again and approve. Record a simulated payment with proof and a Bangladesh date between batch creation and today. Verify a single proof, audit trail and one queued statement per assigned partner user. Test a duplicate method and reference, a repeated confirmation and an audited adjustment. A paid batch must remain immutable.

### Finance rollback

Pause uploads, review decisions, reservations, payment recording, adjustments and the worker. Wait for in-flight writes. Reconcile receipt status, held balances, allocation IDs, payment references, proof files, adjustments and statement keys against MariaDB. Investigate uncertain commits before retrying. Keep both copies of any disputed evidence until reconciled. Return the complete group to the compatible Node release using the same data and private storage. Disable `CAMPAIGN_FINANCE_ENABLED`, rebuild caches, check links and balances, then resume. Never replay a transfer or restore stale records over committed payments.

## Delivery settings and Test worker

1. Use the isolated writable MariaDB Test site above. Keep a protected copy of `TEST_ENCRYPTION_KEY` outside the repository. Reuse the same Test signing and encryption keys across PHP-FPM, CLI and the compatible Node release. Grant SELECT on schema_migrations, delivery_mode, delivery_templates, delivery_settings, delivery_outbox, delivery_attempts, message_inbox, fake_upmind_events, vouchers, redemptions, receipts, users and invoice_requests. Add INSERT and UPDATE for delivery_mode, delivery_settings, delivery_templates, delivery_outbox, delivery_attempts, message_inbox and fake_upmind_events. Retain the preceding session, rate limit and audit grants.
2. Enable `CAMPAIGN_DELIVERY_ENABLED=true` with Test auth. Route the exact methods and paths in [delivery.php](laravel/routes/delivery.php) under `/api` to Laravel. Keep `LOCAL_DEMO_ADMIN=false` on Enhance. The full Test inbox requires a local demo session on direct loopback with no proxy headers. Hosted admins see delivery metadata and attempts. Restrict access to private logs, caches and backups.
3. Leave `EMAIL_DELIVERY_MODE=local` and `SMS_DELIVERY_MODE=local`. Save fictional credentials, check them locally, leave secrets blank on edits and queue a sample. The local check opens the credential and renders the current template. Samples use fictional recipients. The SMS OTP body stays fixed. Preview an edited template and verify only new jobs use the new revision.
4. Optional external checks require a separately authorized private staging session, a recent administrator password login and the relevant channel set to `allowlist`. SMTP also requires an exact `TEST_SMTP_HOST` match with port 465 TLS or 587 STARTTLS. SMS checks use only the fixed BulkSMSBD HTTPS balance endpoint. Both checks contact the provider with saved credentials. Neither sends a message. Return to local mode and rebuild cached configuration after checks. Live mode and external delivery are disabled in this Laravel release.
5. Pause the Node schedule and manual processing. Let existing jobs finish. Inspect pending jobs tagged with external transports before handover. The Test worker suppresses these jobs. Enable `CAMPAIGN_WORKER_ENABLED=true`, run `php artisan optimize` and run `php artisan campaign:deliver` as the website user from the Laravel directory. Check the counts, local inbox, simulated events and delivery attempts. Run it again to confirm no duplicate deliveries.
6. Configure one Enhance scheduled task every minute. Replace the example paths with the website's absolute release, private log and PHP CLI paths. Use a private lock path shared across releases. Confirm `flock` is installed. The command terminates after each batch.

```sh
cd /home/SITE/current/laravel && /usr/bin/flock -n /home/SITE/private/delivery.lock /usr/bin/php artisan campaign:deliver >> /home/SITE/private/delivery.log 2>&1
```

Each scheduled run queues up to 100 expiry reminders for available vouchers due within 24 hours and 100 reminders for receipts missing after 24 hours. It processes up to 50 due jobs. Manual processing drains due jobs only. A lease lasts 30 seconds. After failure or an expired lease, retries wait 1, 5, 30, 120, 360, 720 and 1,440 minutes. The eighth unsuccessful attempt ends automatic retries. Monitor cron exit codes, failed jobs, expired leases, oldest pending work, free space and private log rotation. Review the reason before retrying a failed local job. Request fresh OTPs and invitations through the original workflow.

For rollback, pause both schedules and manual runs, wait for active leases and reconcile outstanding jobs, attempts, inbox keys, simulated events and settings revisions. Preserve the keys and all queue tables. Disable the worker and delivery switches, rebuild cached configuration, route the group back together and resume one compatible Node Test schedule. Check the next run for duplicate reminders or deliveries. Keep all real transports disabled.

## Admin dashboard and staff access

1. Use the writable authentication rehearsal above with `DB_CONNECTION=mariadb`, `DB_DATABASE=coffee_staging` and local Test delivery. Retain the preceding grants and allow SELECT on reporting tables and audit_events. Grant SELECT, INSERT, UPDATE and DELETE on staff_credentials and DELETE on contacts and admin_mfa for account revocation. Keep the existing session deletion and OTP update grants. Staff removal retains the user ID for financial and audit history.
2. Keep `LEGACY_SCRYPT_ENABLED=true` while Node rollback is required. Confirm Python scrypt support and subprocess access from both PHP-FPM and CLI. With the helper disabled, new and reset passwords require PHP Argon2id and those passwords cannot be verified by the original Node service.
3. Enable `CAMPAIGN_AUTH_ENABLED=true` and `CAMPAIGN_ADMIN_ENABLED=true`. Run `php artisan optimize` and route the eleven methods and paths in [admin.php](laravel/routes/admin.php) under `/api` together. Other dashboard sections retain their own switches. The local MariaDB drill forwards all browser API calls to Laravel. Keep that adapter off Enhance.
4. For a new Test database without an owner, run `php artisan campaign:setup-owner` once from a private interactive terminal without recording or redirecting output. Save the generated password in a password manager. The command refuses to replace an existing account. Use `/superass` for the owner and `/staff` for staff. An OTP administrator can read analytics and audit history. Managing staff requires a password session and writes require sign-in within 15 minutes.
5. Check all three dashboard ranges, queues, customer edits, redemption search and audit details. Create a fictional administrator, change its email, reset its password and remove it with confirmation. Verify old sessions stop working and audit records remain. Check customer and partner sessions cannot read admin data.
6. Run `php artisan campaign:operations` as the website user. Read the JSON metrics and alerts. Exit 0 means healthy, 1 indicates an alert and 2 indicates a configuration or database check failure. Investigate failed deliveries or refund sync, expired leases, jobs overdue by five minutes, inaccessible storage or less than 10% free space.

For rollback, pause account changes, verify password compatibility, disable the admin switch and rebuild configuration. Route the group back to Node and recheck sign-in and permissions. Preserve audit entries, credential changes and session revocations.

## Rollback and release controls

For a failed staging check, switch the staging document root back to the last verified release, reload PHP if needed and repeat both probes, or disable the checker on first installation. No data restoration is required for this read-only checker. Before any future write-capable cutover rehearse coordinated backups of private evidence and MariaDB, drain writes and jobs, verify backward compatibility and reconcile intervening transactions before any restore. See [rollback procedures](docs/operations.md).

Production is blocked pending full API and browser parity, proxy and isolation verification, tested worker handover, recovery rehearsal and signed release approval. DevOps alone manages GitLab CI/CD configuration. Protect main and use reviewed feature or hotfix branches. Build and test the candidate, automatically stage a staging-vX.Y.Z tag, obtain Commercial and Customer Care QA plus Product-approved notes and give at least three business days' notice. Only tag the approved revision vX.Y.Z and trigger production manually. No tag is authorized by this document.

Designate on-call coverage, notify managers and share dashboards. Require deployer availability and hourly updates for four hours. Monitor errors below baseline +5%, latency below baseline +15%, resources, database and user impact for at least 24 incident-free hours. Log incidents in ClickUp. Hold a review within 48 hours with engineering, DevOps and QA, including logs, comparisons, lessons and actions. Emergencies require documented manager approval and a 60-minute incident review with root cause, timeline, impact and assigned actions. Review this runbook with every deployment change and rehearse quarterly.
