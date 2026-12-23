# Test deployment at campaign.eyhost.top

Use a dedicated Enhance website with campaign.eyhost.top as its primary domain. Point DNS to the site and enable HTTPS. Keep the source checkout, .env, private files and onboarding secrets outside the public document root. Restrict access to testers and use fictional records. This build stores SMS, email and webhook deliveries locally.

## Existing GitHub deployment

In Enhance, set these worker environment variables and restart the HTTP worker.

```dotenv
APP_URL=https://campaign.eyhost.top
HOST=0.0.0.0
PORT=3001
```

Proxy / to port 3001. Use the deployed repository root (~/deploys/current) for npm start and scheduled jobs. Supply the same environment to CLI and cron jobs. Keep private storage and secrets outside the deployment directory. Preserve existing keys and database credentials. The setup script leaves existing .env files untouched. Check the worker settings for overrides if the old URL persists.

## First installation (manual clone)

As the website user, select Node 22.12 or newer in the 22.x series. Create a fresh local MariaDB 11.8 database and a dedicated user with migration rights on this database. The following commands assume a checkout in the website user's home directory.

```sh
cd ~
git clone https://github.com/faithcoder/coffeeCampaign.git cafe
cd cafe
npm ci --include=dev
npm run setup:enhance
```

Edit the generated .env privately. Set TEST_DATABASE_URL to the local database URL with percent-encoded credentials and the database name. Set TEST_DATABASE_SOCKET only if using a Unix socket. Keep the generated keys stable and back them up separately. Confirm the website user can write to the private cafe-test-data directory. Set TRUSTED_PROXY_CIDRS to the actual forwarding proxies. Use 127.0.0.1/32 only for a verified local IPv4 proxy that sanitizes or appends forwarding headers. Confirm the Cloudflare and Enhance forwarding chain with two distinct clients.

```sh
npm run build
npm run migrate
npm run seed
node --import tsx scripts/provision-admin.ts admin@example.test
node dist/server/worker.js
npm run check:enhance
```

Seed and enroll the administrator once. Import the private/admin-onboarding file into an authenticator, then remove the file. The readiness command checks the origin and runtime flags, proxy configuration, private storage, build assets, migrations and queue. Resolve alerts before opening the site.

## Enhance settings

In [Enhance Node.js settings](https://enhance.com/docs/website-tools/nodejs), choose Node 22, working directory `cafe`, automatic startup, command `npm start`, and proxy the whole domain at `/` to port 3001. Schedule `cd ~/cafe && node dist/server/worker.js` every minute with the website user's Node 22 executable available on PATH. The worker exits after processing a batch.

Verify the public routes after deployment.

```sh
curl -fsS https://campaign.eyhost.top/api/health
curl -fsS https://campaign.eyhost.top/api/ready
curl -fsS https://campaign.eyhost.top/api/auth/local-admin
```

Expect Test mode, ready status and disabled local admin access. Verify that source files and .env are inaccessible over HTTP.

## Counter test

Open /dashboard with ayesha@example.test and /staff in a separate browser session with partner@example.test. After each login request, retrieve the OTP privately over SSH using `npm run inbox -- ayesha@example.test` or `npm run inbox -- partner@example.test`. For admin@example.test use the same command plus the authenticator code.

Search for Garden Coffee Banani, select the matching address, enter a bill and request approval. Run `npm run inbox` privately and check the shop SMS for the customer name, phone and POS code. Compare the cashier queue, customer screen and approved receipt. The shop receives the verified customer number when available, otherwise the invoice number marked unverified or a phone unavailable notice.

For upgrades, back up MariaDB and private storage first. Pause writes and the worker, update the checkout, install dependencies, build, migrate and run the checks again. Restart the app and worker schedule. See [operations](operations.md) for rollback procedures.

## MariaDB on Enhance

Use a dedicated empty MariaDB database with utf8mb4 and InnoDB. Check the actual version with `SELECT VERSION();`. The Laravel branch is tested on MariaDB 11.8.10. The existing mysql2 driver uses the same mysql:// URL scheme for both engines. For example, set `TEST_DATABASE_URL=mysql://USER:PASSWORD@HOST:3306/campaign1_test` with the exact names and host from Enhance. Percent-encode credentials. Leave TEST_DATABASE_SOCKET empty for TCP.

For a fresh site run `npm run migrate` from ~/deploys/current with the database environment available. Seed only a dedicated fictional Test database. Do not put seeding in the GitHub build command. Check /api/ready after restarting the worker. Use a separate disposable database for integration tests.

The optional [MySQL baseline](../backups/mysql-schema-7a8437f.sql) contains schema and migration checksums at commit 7a8437f. It contains no customer records, credentials or uploads. To restore that baseline, import the SQL into an empty database only, then run `npm run migrate` for newer migrations. Never import over existing tables. Keep actual data dumps, keys and receipt backups private and outside Git. Existing populated databases need a separate backed-up data transfer and reconciliation before switching connections.

Use the MariaDB client or phpMyAdmin for the MariaDB schema import. Run `npm run test:mariadb` on a development machine for the disposable MariaDB restore, Laravel and browser suites. For Laravel use `DB_CONNECTION=mariadb` and follow the [staging runbook](../DEPLOYMENT.md).
