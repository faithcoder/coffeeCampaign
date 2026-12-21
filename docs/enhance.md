# Test deployment at cafe.eyhost.top

Use a dedicated Enhance website with cafe.eyhost.top as its primary domain. Point DNS to the site and enable HTTPS. Keep the source checkout, .env, private files and onboarding secrets outside the public document root. Restrict access to testers and use fictional records. This build stores SMS, email and webhook deliveries locally.

## First installation

As the website user, select Node 22.12 or newer in the 22.x series. Create a fresh local MySQL 8 database and a dedicated user with migration rights on this database. The following commands assume a checkout in the website user's home directory.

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
curl -fsS https://cafe.eyhost.top/api/health
curl -fsS https://cafe.eyhost.top/api/ready
curl -fsS https://cafe.eyhost.top/api/auth/local-admin
```

Expect Test mode, ready status and disabled local admin access. Verify that source files and .env are inaccessible over HTTP.

## Counter test

Open /dashboard with ayesha@example.test and /staff in a separate browser session with partner@example.test. After each login request, retrieve the OTP privately over SSH using `npm run inbox -- ayesha@example.test` or `npm run inbox -- partner@example.test`. For admin@example.test use the same command plus the authenticator code.

Search for Garden Coffee Banani, select the matching address, enter a bill and request approval. Run `npm run inbox` privately and check the shop SMS for the customer name, phone and POS code. Compare the cashier queue, customer screen and approved receipt. The shop receives the verified customer number when available, otherwise the invoice number marked unverified or a phone unavailable notice.

For upgrades, back up MySQL and private storage first. Pause writes and the worker, update the checkout, install dependencies, build, migrate and run the checks again. Restart the app and worker schedule. See [operations](operations.md) for rollback procedures.
