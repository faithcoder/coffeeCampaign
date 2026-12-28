# Deploy the Laravel Test site from GitHub

Existing Laravel schema 056 requires the [one-time Upmind v2 upgrade](upmind-enhance.md) before normal deployment. Keep integration switches off until setup is complete.

For optional [live SMTP and BulkSMSBD delivery](enhance-delivery.md), use the owner switch after setup. The default installation keeps messages local.

This procedure switches the existing campaign.eyhost.top website to an isolated Test installation. The old application's accounts, vouchers, evidence and jobs stay in its original database and storage. Keep real users and Upmind traffic off this hostname during testing. No separate staging domain is needed.

## 1. Prepare the website

**Before pushing to the connected branch**, close Configure GitHub deploy with Cancel. In the Details row turn off **Auto deploy when pushed to GitHub** and confirm the switch stays off after reload. A blank build script can allow a clone alone to count as a successful deployment. Leave the existing Node worker running while preparing the site.

In Enhance, record the existing branch or tag, release, document root, build command, PHP version, proxy, worker commands, environment and schedules. Keep the old installation and a recoverable backup. If the old app runs from deploys/current, record its physical path with `readlink -f "$HOME/deploys/current"` and its commit before switching.

Create a **new empty local MariaDB database** using utf8mb4, preferably utf8mb4_bin as tested. Its name must end in `_test`, including any account prefix. Grant a dedicated user installation privileges on this database only. Plan to reduce its grants to SELECT, INSERT, UPDATE and DELETE after initialization. Never grant access to the previous database. MariaDB 11.8 was tested.

Select PHP 8.5 or 8.4 for web and CLI with Argon2id, PDO MySQL, GD with WebP, PNG and JPEG, mbstring, OpenSSL, XML and fileinfo. Allow uploads of at least 10 MiB and larger POST bodies. The build needs Bash, Composer 2, Node 22.12+ within the 22 series and npm on its PATH. Check them as the website SSH user. The build shell may have a different PATH.

```sh
cd "$HOME"
php -v
composer --version
node -v
npm -v
command -v php
command -v flock
command -v python3
umask 077
mkdir -p campaign-shared/private campaign-shared/logs
chmod 700 campaign-shared campaign-shared/private campaign-shared/logs
cd campaign-shared
```

## 2. Prepare the persistent environment once

Copy the full text of [laravel/enhance.env.example](../laravel/enhance.env.example) from the GitHub branch into **template.env** using `nano template.env`. Use Python 3 for this one-time setup. In the same private SSH session run

```sh
python3 - <<'PYTHON'
from pathlib import Path
import base64, secrets

template = Path("template.env").read_text()
if "APP_ENV=enhance" not in template.splitlines():
    raise SystemExit("Check the Enhance template")
settings = {
    "APP_KEY": "base64:" + base64.b64encode(secrets.token_bytes(32)).decode(),
    "TEST_SIGNING_SECRET": secrets.token_hex(32),
    "TEST_ENCRYPTION_KEY": secrets.token_hex(32),
    "TEST_STORAGE_ROOT": str(Path("private").resolve(strict=True)),
}
lines = template.splitlines()
for key, value in settings.items():
    if lines.count(key + "=") != 1:
        raise SystemExit("Expected one empty entry for " + key)
    lines[lines.index(key + "=")] = key + "=" + value
with Path(".env").open("x") as file:
    file.write("\n".join(lines) + "\n")
PYTHON
chmod 600 .env
nano .env
```

The generator refuses to overwrite an existing .env. Back up the keys privately. On later deployments reuse the file. Enter DB_DATABASE, DB_USERNAME, DB_PASSWORD and the local DB_HOST or DB_SOCKET. Use the exact absolute TEST_STORAGE_ROOT generated above. Choose one client IP mode below. Preserve Host and Origin, enforce HTTPS, block direct origin bypass and check separate rate limits from two client networks. Bypass caches for HTML and /api/*.

Keep all other template settings, including disabled invoice intake, local delivery, Test mode, MFA and disabled demo access. Avoid conflicting panel environment overrides. Keep the shared directory and every release outside all public roots. Protect the deployment branch since its code runs as the website user.

### Choose how PHP identifies visitors

For a restricted first test, or when PHP already receives the visitor IP in REMOTE_ADDR, use these two lines in the shared .env. Edit existing lines in place. Older templates need the first line added.

```dotenv
CLIENT_IP_MODE=direct
TRUSTED_PROXY_CIDRS=
```

Direct mode uses only PHP REMOTE_ADDR. It ignores all forwarding headers in Laravel. A gateway from ip route or a site address from DNS cannot establish the HTTP proxy chain. If PHP sees a shared proxy IP, visitors behind it will share rate limits. Verify the result after sign-in before allowing other testers.

For a forwarding proxy, use `CLIENT_IP_MODE=proxy` and provide the verified comma-separated trusted networks in `TRUSTED_PROXY_CIDRS`. This is the default for older environments without a mode. The application walks X-Forwarded-For right to left only through trusted peers and stops at the first untrusted address. Confirm the ingress sanitizes or appends the chain. For Cloudflare, [authenticate the origin connection](https://developers.cloudflare.com/fundamentals/reference/http-headers/) and include [Cloudflare networks](https://www.cloudflare.com/ips/) only when they participate in that trusted chain. No individual Cloudflare header is trusted unconditionally. Enhance rejects blank proxy ranges, /0 ranges, unknown modes and a trust list in direct mode.

## 3. Switch in a maintenance window

A successful build changes the active release immediately. Restrict access to testers, pause writes and schedules, drain workers, then take a coordinated backup of the original database and private files. Stop the old Node worker and disable its HTTP proxy. Remove any old npm start worker from the new deployment settings. Keep the original app for rollback. If the website connection is pinned to the previous branch, change the site-level mapping only.

Under Websites → campaign.eyhost.top → GitHub click the pencil beside the branch. In Configure GitHub deploy, keep the repository and branch and paste the first build command into **Build script**. The panel runs it from the cloned directory. Leave out any extra cd or npm start command. Save and start one manual deployment when ready. See [Enhance GitHub deployments](https://enhance.com/docs/github-deploy/github-deploy-on-enhance).

| Setting | Value |
|---|---|
| Repository | faithcoder/coffeeCampaign |
| Branch | feature/laravel-migration |
| Build working directory | Repository root |
| Publish directory if shown | laravel/public |
| Worker command | Leave empty |
| Auto deploy | Off |
| First build only | `bash scripts/deploy-enhance.sh --init-test coffee_test` |
| Every later build | `bash scripts/deploy-enhance.sh` |

If SSH shows Node 22.24.0 under NVM but the default is a different major version, put `export PATH="$HOME/.nvm/versions/node/v22.24.0/bin:$PATH"` on a separate line before the build command. Use the path confirmed with `nvm which 22`.

The configuration dialog may only have Repository, Branch or tag and Build script. If the publish field is absent, open **Domains** and locate the document root for campaign.eyhost.top. After a successful build, set it to the website-relative `/deploys/current/laravel/public` or its absolute equivalent if required. Verify with `realpath "$HOME/deploys/current/laravel/public"` in SSH. Keep the path through `current` in the panel so subsequent builds take effect. Never point a public root to the full clone. Keep the site restricted until the PHP root and Node proxy are correct.

Replace coffee_test with the exact new database name before saving the first command. Deploy manually. The script typechecks and builds React, installs locked PHP dependencies, links the shared .env, caches Laravel and verifies the schema and ledger. It never changes the current symlink itself. It runs no worker and creates no owner. Expect “Enhance Test build verified” before publication.

**Remove --init-test and its database argument after the first successful initialization.** If verification fails after initialization, inspect the database first. Use the regular build for a complete schema. A partially applied MariaDB schema requires review and a fresh empty database. Never reset an existing database to fix a build. A failed build leaves the previous release selected, but manual changes to workers and proxies still need restoring.

## 4. Verify and schedule

Reduce the database user's privileges. If credentials changed, update the shared .env and run a normal deployment to refresh cached configuration. In SSH run

```sh
cd "$HOME/deploys/current/laravel"
php artisan campaign:verify
php artisan campaign:operations
php artisan campaign:setup-owner
php artisan campaign:deliver
```

Run setup-owner once in an unrecorded terminal. Save the displayed password securely. Check [/api/health](https://campaign.eyhost.top/api/health) for enhance-test and Live disabled, then [/api/ready](https://campaign.eyhost.top/api/ready) for ready. Sign in at [/superass](https://campaign.eyhost.top/superass) with the owner email in laravel/app/Services/Auth/Access.php. Check deep links and CSS. All missing paths including /assets/* must reach laravel/public/index.php. Purge cached HTML. Keep access restricted to testers.

In the same signed-in owner browser, open [/api/admin/client-ip](https://campaign.eyhost.top/api/admin/client-ip). The uncached response reports the selected mode and the IP used for logs and rate limits. Compare with your expected public address on Wi-Fi, then repeat over mobile data with Wi-Fi and VPN disabled. If the address is a gateway, an edge address or otherwise wrong, keep access restricted and correct the upstream configuration or use verified proxy mode. After editing the shared .env run a normal deployment without --init-test to rebuild the configuration cache and repeat both checks.

In Enhance Cron Jobs schedule one task every minute. Use the exact PHP and flock paths from step 1. For example, if both tools are in /usr/bin and the job runs as the website user with the same HOME, enter

```sh
cd "$HOME/deploys/current/laravel" && /usr/bin/flock -n "$HOME/campaign-shared/worker.lock" /usr/bin/php artisan campaign:deliver >> "$HOME/campaign-shared/logs/worker.log" 2>&1
```

Confirm the log advances and rotate it. Run `php artisan campaign:test-inbox` in a private SSH terminal for simulated messages after processing. Verify a fictional voucher, partner approval, receipt review and settlement. For a ৳400 bill and ৳500 voucher check a ৳400 payable and ৳100 forfeited. Check campaign:verify and campaign:operations again. Email and SMS default to local delivery. Invoice intake and transfers stay disabled.

## 5. Updates and rollback

Use manual deployment with the regular build command after reviewing the branch. The build checks existing migration checksums and never upgrades a database automatically. For rollback, restrict traffic, pause the Laravel schedule, preserve Test data separately and restore the original revision, document root, configuration, worker, proxy and schedule. Confirm its database, login and ledger before reopening. Never point the original Node app at the Laravel Test database.

For local regression testing use `npm run test:mariadb -- --enhance-github` with the [development prerequisites](../DEPLOYMENT.md#validate-a-candidate). This uses two temporary release directories and a socket-only MariaDB server.
