# Coffee Campaign deployment

## Scope of this branch

The current React and Express application remains the only complete runtime. See [Enhance Test setup](docs/enhance.md) and [operations and recovery](docs/operations.md). Keep the current website and all its workers on their existing release. Disable any automatic branch deployment to that site before experimenting.

The Laravel project runs a separate **read-only staging check**. It exposes two probes and an Artisan reconciliation command. It cannot serve the dashboards, handle issuance, run deliveries or replace the application. Do not direct customer traffic, callbacks or production credentials to it.

## Validate a candidate

Use Node 22.12 or later in the 22 series, PHP 8.4 or 8.5 with PDO MySQL, Composer 2, local MySQL server and client utilities, and Playwright Chromium. Run from a clean checkout with no production environment loaded.

```sh
npm ci
npm run build
composer --working-dir=laravel install --no-interaction
(cd laravel && vendor/bin/pint --test app bootstrap/app.php bootstrap/providers.php config routes tests public/index.php artisan && vendor/bin/phpunit)
npm run test:isolated -- --laravel
```

The combined drill uses a disposable socket-only MySQL instance, simulated messages and temporary evidence. It checks both matching and deliberately inconsistent data. Use the existing SQL migration files unchanged. Laravel has no schema-writing role here.

## Enhance setup for a private staging check

1. Create a separate, access-restricted HTTPS website for staging. Confirm PHP 8.4 or 8.5 for web and CLI, Composer and local MySQL access. Keep the existing production domain untouched. Restrict origin access and strip untrusted forwarding headers. Verify the actual proxy chain and distinct client limits before moving authenticated endpoints.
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

## Rollback and release controls

For a failed staging check, switch the staging document root back to the last verified release, reload PHP if needed and repeat both probes, or disable the checker on first installation. No data restoration is required for this read-only checker. Before any future write-capable cutover rehearse coordinated backups of private evidence and MySQL, drain writes and jobs, verify backward compatibility and reconcile intervening transactions before any restore. See [rollback procedures](docs/operations.md).

Production is blocked pending full API and browser parity, proxy and isolation verification, tested worker handover, recovery rehearsal and signed release approval. DevOps alone manages GitLab CI/CD configuration. Protect main and use reviewed feature or hotfix branches. Build and test the candidate, automatically stage a staging-vX.Y.Z tag, obtain Commercial and Customer Care QA plus Product-approved notes and give at least three business days' notice. Only tag the approved revision vX.Y.Z and trigger production manually. No tag is authorized by this document.

Designate on-call coverage, notify managers and share dashboards. Require deployer availability and hourly updates for four hours. Monitor errors below baseline +5%, latency below baseline +15%, resources, database and user impact for at least 24 incident-free hours. Log incidents in ClickUp. Hold a review within 48 hours with engineering, DevOps and QA, including logs, comparisons, lessons and actions. Emergencies require documented manager approval and a 60-minute incident review with root cause, timeline, impact and assigned actions. Review this runbook with every deployment change and rehearse quarterly.
