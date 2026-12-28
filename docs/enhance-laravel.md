# Test Laravel directly on campaign.eyhost.top

Existing Laravel schema 056 requires the [one-time Upmind v2 upgrade](upmind-enhance.md) before normal deployment. Keep integration switches off until setup is complete.

For optional [live SMTP and BulkSMSBD delivery](enhance-delivery.md), use the owner switch after setup. The default installation keeps messages local.

This procedure temporarily replaces the application serving the existing hostname. There is no staging domain. Use a maintenance window, restrict the site to your testers at the edge and origin, and use fictional data. Keep the old release, database and evidence intact. If normal users need uninterrupted access, postpone the switch. Pushing this branch does not switch Enhance.

## Prepare the release locally

Use a clean checkout of `feature/laravel-migration` with Node 22.12+ in the 22 series, Composer 2 and PHP 8.4 or 8.5. Disable any automatic deployment of this branch. From the repository root run

```sh
npm ci
npm run build:enhance
CAMPAIGN_RELEASE_ARCHIVE="$PWD/dist/campaign-$(git rev-parse HEAD).tar.gz" npm run test:mariadb
```

The last command requires the local tools listed in [the validation guide](../DEPLOYMENT.md#validate-a-candidate) and uses disposable fixtures. Upload only the matching archive and checksum from dist to a private location. Verify the SHA-256 against your local result. The archive contains the compiled React site, PHP application, locked production dependencies, SQL files and this guide. Build tools, Node server, Python helpers and real environment files stay off the server.

## Prepare Enhance before switching traffic

1. Record the original document root, application type, proxy, processes, scheduled tasks, TLS and cache rules. Preserve the existing environment and keys privately. Back up the current MariaDB database and private evidence together after pausing writes and draining workers before cutover. Verify recovery in isolation.
2. Create a **new empty local MariaDB database** such as `coffee_test` and a separate account limited to it. An Enhance prefix is fine. The name must end in `_test`. Never use the current application's database, a Live copy or its keys. Give the installer full privileges on this empty database only. After initialization use a runtime account with SELECT, INSERT, UPDATE and DELETE on this database only. Use MariaDB 11.8 as tested. Check other versions before switching.
3. Select PHP 8.4 or 8.5 for the website and scheduled CLI. Verify Argon2id, PDO MySQL for MariaDB, mbstring, OpenSSL, fileinfo, XML, GD with JPEG, PNG and WebP, and preferably EXIF. Allow 10 MiB uploads with at least 12 MiB post and proxy limits, and sufficient image processing memory. Keep the application, bootstrap/cache, storage, secrets, logs and uploads outside all public roots. Run commands as the website user. Replace the example paths, archive name, account and database with actual values.

```sh
umask 077
cd /home/SITE/private
sha256sum -c campaign-REVISION.tar.gz.sha256
mkdir release-REVISION
mkdir -p campaign-test-files
chmod 700 campaign-test-files
tar -xzf campaign-REVISION.tar.gz -C release-REVISION
cd release-REVISION/laravel
php -v
umask 077
python3 - <<'PYTHON'
from pathlib import Path
import secrets

lines = Path("enhance.env.example").read_text().splitlines()
for key in ("TEST_SIGNING_SECRET", "TEST_ENCRYPTION_KEY"):
    if lines.count(key + "=") != 1:
        raise SystemExit("Expected one empty entry for " + key)
    lines[lines.index(key + "=")] = key + "=" + secrets.token_hex(32)
with Path(".env").open("x") as file:
    file.write("\n".join(lines) + "\n")
PYTHON
php artisan key:generate
```

Generate keys once on first installation. For future releases reuse the protected Test environment with its original keys and storage. Edit `.env` privately. Set DB_DATABASE, DB_USERNAME, DB_PASSWORD and TEST_STORAGE_ROOT (absolute path to campaign-test-files). Use the local DB host or socket. Keep APP_ENV=enhance, APP_MODE=test, APP_DEBUG=false, APP_URL=https://campaign.eyhost.top, all seven campaign switches enabled and legacy scrypt disabled. The hosted profile uses native PHP Argon2id for new staff and PINs. It cannot share credentials with the Node application.

For direct mode set CLIENT_IP_MODE=direct and leave TRUSTED_PROXY_CIDRS empty. For proxy mode set CLIENT_IP_MODE=proxy and list the verified trusted ingress networks in TRUSTED_PROXY_CIDRS, including intermediary proxies when present. See [client IP verification](enhance-github.md#choose-how-php-identifies-visitors). Confirm Enhance sanitizes and appends the chain, restrict direct origin access and check two independent clients receive separate limits. Never trust every address. In proxy mode the server walks X-Forwarded-For from the socket peer through trusted hops only. Use HTTPS redirects, preserve Host, Origin and cookies, bypass caches for application pages and /api/*, and disable script rewriting. Only hashed /assets/* may be cached.

## Initialize and verify

Run the first command once with the installer credentials. It refuses a nonempty database. If initialization fails, inspect the partial schema and use a new empty database. MariaDB DDL can commit independently. Never run migrate:fresh or the Node seed scripts.

```sh
php artisan campaign:init-test coffee_test
```

Switch to the restricted runtime credentials in .env, then run

```sh
php artisan optimize
php artisan route:list
php artisan campaign:verify
php artisan campaign:operations
php artisan campaign:setup-owner
php artisan campaign:deliver
```

Expect 105 routes, a matched ledger and no alerts. Owner setup runs once in a private SSH terminal and prints a password once. Save it in a password manager. Avoid recording the session. Refresh cached configuration after any environment change. Do not copy cached files between releases.

## Switch and test

Pause the original worker, stop forwarding requests to Node and point the website root **only** to `/home/SITE/private/release-REVISION/laravel/public`. Use index.php as the directory index. Enable the shipped Apache rewrite rules or an equivalent front controller that forwards missing paths, including /assets/*, to index.php with the query string. If the panel cannot expose only this directory, leave the old application in place. Never expose the repository or link private storage into public. Reload PHP and purge old edge HTML.

Check [/api/health](https://campaign.eyhost.top/api/health) for `enhance-test` and Live disabled, then [/api/ready](https://campaign.eyhost.top/api/ready) for ready. Open [owner sign-in](https://campaign.eyhost.top/superass) using the configured owner email in laravel/app/Services/Auth/Access.php. Check [staff](https://campaign.eyhost.top/staff), [partners](https://campaign.eyhost.top/partner) and [customers](https://campaign.eyhost.top/). Confirm real CSS, JavaScript and fonts load, deep links survive refresh, demo login is disabled and the previous app cookie grants no access.

Schedule one task every minute using absolute paths and a private lock. Verify flock and the PHP CLI path first.

```sh
cd /home/SITE/private/release-REVISION/laravel && /usr/bin/flock -n /home/SITE/private/campaign-test.lock /usr/bin/php artisan campaign:deliver >> /home/SITE/private/campaign-test.log 2>&1
```

Create a fictional partner, branch, invitation and campaign. Issue a manual voucher to a fictional recipient. For simulated invitations and OTPs, run `php artisan campaign:deliver` if needed, then `php artisan campaign:test-inbox` in a private terminal. Enter the exact test email or phone. The command lists up to five recent messages from the last 15 minutes. OTP expiry still applies. Confirm branch search, camera QR, PIN and dashboard approval, receipt upload and review, a simulated payout, audit records and matching totals. A ৳400 bill consumes one ৳500 voucher, credits ৳400 and forfeits ৳100. Check refresh and duplicate submission. Run campaign:verify and campaign:operations again. Monitor task exits, available space and private log rotation.

Invoice intake defaults off. Keep actual Upmind traffic, refund changes and real payouts disabled. Enable external messages separately after the local checks. This release cannot serve Live transactions.

## Restore the existing application

Restrict traffic, stop the Test schedule, wait for requests and jobs to finish and preserve the Test database and files separately. Restore the saved document root, original environment, Node process and proxy settings. Resume only the original schedule against its original database. Purge cached HTML and verify the original health, login and ledger before reopening. Never replay Test jobs or copy Test records or hashes into the original database.
