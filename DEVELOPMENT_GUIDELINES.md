# Coffee Campaign development standards

## Daily workflow

Work on a focused `feature/<name>` branch or create `hotfix/<description>` from main. Use a small reviewed pull request. Keep main protected. Use imperative, prefixed commits such as `feat: add branch search`, `fix: reject expired approvals` or `test: verify voucher retries`. Keep mechanical formatting separate from business changes when preparing commits.

## Code

- Use Laravel for the application API. Keep validation and authorization at the HTTP boundary. Put business rules, retries and transactions in services. Prefer Eloquent models for application entities. Use parameterized queries for aggregate reports, row locking and atomic updates where needed. Never interpolate untrusted values into SQL.
- Use PHP strict types, PSR-12, four spaces, PascalCase classes, camelCase methods and variables, and snake_case database columns. Use the application's Argon2id password and PIN utilities.
- Use strict TypeScript for React. Define response types and narrow unknown values. An exceptional explicit `any` requires a local one-line ESLint exception with the technical reason. Avoid file-wide exceptions. Prefer const, template literals and focused functions. Use Prettier for JS and TS.
- The legacy Node server supports migration regression checks. Enhance serves the compiled frontend and Laravel. Write new server automation in Python or Bash. Keep PHP CLI logic inside Artisan. Start shell scripts with `#!/bin/bash`, quote expansions and use lowercase_with_underscores for locals. Reserve uppercase names for external environment variables.
- Use private local files and MariaDB on Enhance. Keep database credentials, actual customer data, provider keys and production logs out of commits and fixtures. Use synthetic recipients and loopback providers for tests.

## Verification before review

Use Node 22.12 or newer within major 22, PHP 8.4 or 8.5 and Composer. Install the PHP extensions and MariaDB tools in [DEPLOYMENT.md](DEPLOYMENT.md). Run from the repository root.

```sh
npm ci
npm run quality:install
composer --working-dir=laravel install --no-interaction
npm run quality
npm run build
npm test
npm run quality:php
npm audit
npm --prefix tooling/quality audit
composer --working-dir=laravel audit --locked
bash scripts/test-enhance-active.sh
npm run test:mariadb
```

Build before PHPUnit so it can verify the real Vite entry script and security headers. Use `npm run format` for formatting fixes. The quality tools have a separate lockfile because the ESLint parser requires TypeScript 6. The application type check and build continue to use TypeScript 7. No quality tools are installed on Enhance.

The GitHub workflow checks lint, formatting, compilation, unit tests, shell syntax and dependency advisories. It has read-only repository access. The separate MariaDB and Chromium drill uses disposable storage, a local socket, Chromium and Python 3. To include direct Enhance release checks, run `npm run test:mariadb -- --enhance-github` from a clean committed checkout with no live environment loaded.

## Security and release review

- Verify that each HTML response has a new CSP nonce matching the compiled script and bypasses caches. Keep script rewriting disabled. A CSP nonce authorizes a script on one page. Authenticated mutations still require the session CSRF token, origin checks and server-side permissions.
- Verify signed Upmind requests over the original request bytes. Preserve timestamp checks, invoice uniqueness and idempotent retries. Unsigned collection, if enabled, is untrusted and separate from approval. Disable it when no longer needed.
- Use the owner-only client IP diagnostic on two networks after changing proxy settings. Trust only verified forwarding peers. Never trust every network.
- Verify access to private receipts, duplicate approval behavior, notification recipients and rollback. Check for new secrets in diffs and built assets. Coordinate credential rotation and re-encryption for exposed keys before production use.
- Follow the company's release policy for staging tags, QA sign-off, production tags, manual production approval and monitoring. Record any approved exceptions. Only DevOps may edit GitLab CI configuration. The GitHub checks alone cannot prevent direct Enhance auto-deploys.
