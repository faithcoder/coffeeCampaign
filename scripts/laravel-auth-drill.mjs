import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import mysql from 'mysql2/promise';
import { readdir, readFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

async function withServer(env, exercise, cwd = path.resolve('laravel')) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  await once(listener, 'close');
  if (env.LOCAL_DEMO_ADMIN === 'true') env = { ...env, APP_URL: `http://127.0.0.1:${port}` };
  const child = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', (chunk) => {
    const error = chunk.toString().match(/(?:ERROR|Fatal error): ([^:({\n]+)/);
    if (error) console.error('Laravel drill:', error[1].slice(0, 100));
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) {
      if (child.exitCode !== null) throw new Error('PHP exited during startup');
      if (
        await fetch(`${base}/api/health`)
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await delay(100);
    }
    if (!(await fetch(`${base}/api/ready`)).ok) throw new Error('Laravel Test database unavailable');
    await exercise(port);
  } finally {
    if (child.exitCode === null) {
      const done = once(child, 'exit');
      child.kill('SIGTERM');
      await done;
    }
  }
}

export async function authDrill(options, root, driver) {
  const env = {
    ...options.env,
    APP_ENV: 'testing',
    APP_DEBUG: 'false',
    APP_CONFIG_CACHE: path.join(root, 'no-cache.php'),
    APP_KEY: `base64:${randomBytes(32).toString('base64')}`,
    LOG_CHANNEL: 'stderr',
    DB_CONNECTION: driver,
    DB_HOST: 'localhost',
    DB_SOCKET: options.env.TEST_DATABASE_SOCKET,
    DB_DATABASE: 'coffee_test',
    DB_USERNAME: 'root',
    DB_PASSWORD: '',
    DB_URL: '',
    CAMPAIGN_AUTH_ENABLED: 'true',
    CAMPAIGN_ADMIN_ENABLED: 'true',
    CAMPAIGN_COUNTER_ENABLED: 'true',
    CAMPAIGN_FINANCE_ENABLED: 'true',
    CAMPAIGN_DELIVERY_ENABLED: 'true',
    CAMPAIGN_WORKER_ENABLED: 'true',
    CAMPAIGN_MANAGEMENT_ENABLED: 'true',
    UPMIND_SIGNING_SECRET: randomBytes(32).toString('hex'),
    UPMIND_EMAIL_SUPPRESSED: 'true',
    TEST_VOUCHER_EMAIL_OWNER: 'app',
    INVOICE_INTAKE_ENABLED: 'true',
    LARAVEL_STORAGE_PATH: path.join(root, 'laravel-storage'),
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
    LEGACY_SCRYPT_ENABLED: 'true',
    CACHE_STORE: 'array',
    SESSION_DRIVER: 'array',
  };
  if (driver === 'mariadb') {
    const storage = path.join(root, 'enhance-private');
    await mkdir(storage, { mode: 0o700 });
    const archive = process.env.CAMPAIGN_RELEASE_ARCHIVE;
    let cwd = path.resolve('laravel');
    if (archive) {
      const unpacked = path.join(root, 'unpacked');
      await mkdir(unpacked);
      execFileSync('tar', ['-xzf', archive, '-C', unpacked]);
      cwd = path.join(unpacked, 'laravel');
    }
    const hosted = {
      ...env,
      APP_ENV: 'enhance',
      APP_URL: 'https://campaign.eyhost.top',
      DB_DATABASE: 'enhance_test',
      TEST_STORAGE_ROOT: storage,
      LEGACY_SCRYPT_ENABLED: 'false',
      EMAIL_DELIVERY_MODE: 'local',
      SMS_DELIVERY_MODE: 'local',
      TEST_ADMIN_MFA_REQUIRED: 'true',
      LOCAL_DEMO_ADMIN: 'false',
      INVOICE_INTAKE_ENABLED: 'false',
    };
    const artisan = (...args) =>
      execFileSync('php', ['artisan', ...args], {
        env: hosted,
        cwd,
        encoding: 'utf8',
        timeout: 30000,
      });
    if (archive) {
      delete hosted.LARAVEL_STORAGE_PATH;
      delete hosted.APP_CONFIG_CACHE;
      artisan('optimize');
      const routes = JSON.parse(artisan('route:list', '--json'));
      for (const uri of [
        'api/admin/users/lookup',
        'api/auth/request',
        'api/admin/partner-memberships/phone',
      ]) {
        assert(
          routes.some((route) => route.uri === uri && route.method === 'POST'),
          uri,
        );
      }
    }
    if (!archive && hosted.DB_SOCKET.startsWith('/tmp/coffee-drill-')) {
      const fixture = await mysql.createConnection({ socketPath: hosted.DB_SOCKET, user: 'root' });
      try {
        await fixture.query('CREATE DATABASE upgrade_test CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
        await fixture.query('USE upgrade_test');
        await fixture.query(
          'CREATE TABLE schema_migrations(name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL)',
        );
        for (const name of (await readdir('migrations'))
          .filter((n) => n.endsWith('.sql'))
          .sort()
          .slice(0, 56)) {
          const sql = await readFile(`migrations/${name}`, 'utf8');
          await fixture.query(sql);
          await fixture.execute('INSERT INTO schema_migrations VALUES(?,?)', [
            name,
            createHash('sha256').update(sql).digest('hex'),
          ]);
        }
        const upgrade = () =>
          execFileSync('php', ['artisan', 'campaign:upgrade-invoices', 'upgrade_test'], {
            cwd,
            env: { ...hosted, DB_DATABASE: 'upgrade_test', INVOICE_INTAKE_ENABLED: 'true' },
            timeout: 30000,
          });
        upgrade();
        upgrade();
        assert.equal((await fixture.query('SELECT * FROM schema_migrations'))[0].length, 57);
        console.log('Signed intake preflight and repeat-safe upgrade from migration 056 passed.');
      } finally {
        await fixture.end();
      }
    }
    assert.match(artisan('campaign:init-test', 'enhance_test'), /initialized/);
    assert.throws(() => artisan('campaign:init-test', 'enhance_test'));
    assert.match(artisan('campaign:verify'), /Schema verified/);
    assert.match(artisan('campaign:deliver'), /Processed 0/);
    assert.deepEqual(JSON.parse(artisan('campaign:operations')).alerts, []);
    const password = execFileSync('python3', [path.resolve('scripts/drill-owner.py')], {
      cwd,
      env: hosted,
      encoding: 'utf8',
      timeout: 20000,
    });
    await withServer(
      hosted,
      async (port) => {
        const base = `http://127.0.0.1:${port}`;
        const login = await fetch(`${base}/api/auth/password`, {
          method: 'POST',
          headers: { Origin: hosted.APP_URL, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'abdullah.alarif@hosting.com', password, superLogin: true }),
        });
        assert.equal(login.status, 200);
        const cookie = login.headers.get('set-cookie');
        if (
          !cookie?.startsWith('__Host-campaign_enhance_test=') ||
          !/; secure/i.test(cookie) ||
          !/; httponly/i.test(cookie)
        )
          throw new Error('Missing hosted session protections');
        const dashboard = await fetch(`${base}/api/admin/dashboard`, {
          headers: { Cookie: cookie.split(';')[0] },
        });
        assert.equal(dashboard.status, 200);
        const endpoint = `${base}/api/admin/client-ip`;
        assert.equal((await fetch(endpoint)).status, 401);
        const checkIp = async (origin, mode, expected) => {
          const response = await fetch(`${origin}/api/admin/client-ip`, {
            headers: {
              Cookie: cookie.split(';')[0],
              'X-Forwarded-For': '192.0.2.5',
              'CF-Connecting-IP': '192.0.2.6',
            },
          });
          assert.equal(response.status, 200);
          assert.match(response.headers.get('cache-control'), /no-store/);
          assert.deepEqual(await response.json(), { mode, clientIp: expected });
        };
        await checkIp(base, 'proxy', '192.0.2.5');
        await withServer(
          {
            ...hosted,
            APP_CONFIG_CACHE: path.join(root, 'uncached-direct.php'),
            CLIENT_IP_MODE: 'direct',
            TRUSTED_PROXY_CIDRS: '',
          },
          async (directPort) => checkIp(`http://127.0.0.1:${directPort}`, 'direct', '127.0.0.1'),
          cwd,
        );
        const liveEnv = {
          ...hosted,
          APP_CONFIG_CACHE: path.join(root, 'no-live-cache.php'),
          SMS_DELIVERY_MODE: 'allowlist',
          TEST_SMS_ALLOWLIST: '+8801712345678',
          EMAIL_DELIVERY_MODE: 'allowlist',
          TEST_EMAIL_ALLOWLIST: 'fixture@example.org',
          TEST_SMTP_HOST: 'mail.example.test',
        };
        const csrf = (await login.json()).csrf;
        await withServer(
          liveEnv,
          async (livePort) => {
            const prefix = `http://127.0.0.1:${livePort}/api/admin/`;
            const request = async (url, status, data) => {
              const reply = await fetch(prefix + url, {
                method: data ? 'POST' : 'GET',
                body: data && JSON.stringify(data),
                headers: {
                  Cookie: cookie.split(';')[0],
                  'X-CSRF-Token': csrf,
                  Origin: liveEnv.APP_URL,
                  'Content-Type': 'application/json',
                },
              });
              assert.equal(reply.status, status, url);
              return reply.json();
            };
            const settings = 'delivery-settings';
            const sms = { channel: 'sms', to: '01712345678' };
            await request(settings, 200, {
              channel: 'sms',
              revision: 0,
              provider: 'BulkSMSBD',
              sender: 'Coffee',
              secret: 'fixture',
            });
            const emailConfig = {
              channel: 'email',
              revision: 0,
              sender: 'coffee@example.org',
              username: 'fixture',
              host: 'mail.example.test',
              port: 587,
              tls: 'STARTTLS',
              secret: 'fixture',
            };
            for (let i = 0; i < 5; i++) await request(`${settings}/provider`, 422, { channel: 'email' });
            assert.match(
              (await request(`${settings}/provider`, 429, { channel: 'email' })).message,
              /seconds/,
            );
            await request(`${settings}/provider`, 409, sms);
            await request(`${settings}/sample`, 200, {
              channel: 'sms',
              revision: 1,
              sampleId: '6f551f05-362b-499a-b0a3-76705d40e222',
            });
            await request(`${settings}/mode`, 409, { mode: 'live', revision: 0, providers: { sms: 2 } });
            await request(`${settings}/mode`, 200, { mode: 'live', revision: 0, providers: { sms: 1 } });
            assert.equal((await request(`${settings}/access`, 200)).mode, 'live');
            await request(`${settings}/mode`, 409, { mode: 'test', revision: 0 });
            await request(`${settings}/provider`, 422, { channel: 'sms', to: '01712345679' });
            await request(`${settings}/provider`, 202, sms);
            execFileSync('php', [path.resolve('laravel/tests/HostedSmsFixture.php')], {
              cwd,
              env: liveEnv,
              timeout: 15000,
              stdio: 'inherit',
            });
            const sent = (await request('deliveries', 200)).jobs.find((job) => job.transport === 'BulkSMSBD');
            assert.equal(sent.state, 'delivered');
            await request(settings, 409, emailConfig);
            await request(`${settings}/mode`, 200, { mode: 'test', revision: 1 });
            await request(settings, 200, emailConfig);
            await request(`${settings}/mode`, 200, {
              mode: 'live',
              revision: 2,
              providers: { sms: 1, email: 1 },
            });
            await request(`${settings}/provider`, 202, { channel: 'email', to: 'fixture@example.org' });
            await request(`${settings}/mode`, 200, { mode: 'test', revision: 3 });
            // Only the disabled, local-only configuration processes the cancelled email.
            artisan('campaign:deliver');
            const cancelled = (await request('deliveries', 200)).jobs.find((job) => job.transport === 'SMTP');
            assert.equal(cancelled.state, 'failed');
            console.log(
              'Owner delivery switch, stale revision, allowlist, simulated BulkSMSBD and cancellation passed.',
            );
          },
          cwd,
        );
        const index = await (await fetch(`${base}/`)).text();
        const assets = Array.from(index.matchAll(/"(\/assets\/[^"]+)"/g), (m) => m[1]);
        assert.ok(assets.length >= 2);
        for (const file of assets) {
          const asset = await fetch(base + file);
          assert.equal(asset.status, 200);
          assert.ok((await asset.arrayBuffer()).byteLength > 0);
        }
        for (const url of ['/', '/dashboard', '/staff', '/superass', '/partner', '/r/ABC', '/invite/abc']) {
          const response = await fetch(base + url);
          assert.equal(response.status, 200);
          assert.match(response.headers.get('cache-control'), /no-store/);
          assert.match(await response.text(), /id="root"/);
        }
        for (const url of ['/api/missing', '/.env', '/assets/missing.js', '/storage/receipts/a.jpg']) {
          assert.equal((await fetch(base + url)).status, 404);
        }
        assert.equal((await fetch(`${base}/api/auth/local-admin`)).status, 200);
        assert.equal((await (await fetch(`${base}/api/auth/local-admin`)).json()).enabled, false);
      },
      cwd,
    );
    console.log(
      'Enhance Test owner sign-in, dashboard, assets, initialization, repeat refusal, probes, React paths, private files and worker passed.',
    );
  }
  execFileSync('node', ['--import', 'tsx', 'scripts/laravel-smtp.ts'], {
    env,
    timeout: 60000,
    stdio: 'inherit',
  });
  console.log('Laravel SMTP loopback authentication passed with TLS and STARTTLS.');
  await withServer(
    {
      ...env,
      APP_ENV: 'local',
      DB_DATABASE: 'coffee_development',
      LOCAL_DEMO_ADMIN: 'true',
      TRUSTED_PROXY_CIDRS: '',
    },
    async (port) => {
      const origin = `http://127.0.0.1:${port}`;
      const login = await fetch(`${origin}/api/auth/local-admin`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@example.test' }),
      });
      assert.equal(login.status, 200);
      const Cookie = login.headers.get('set-cookie').split(';')[0];
      const path = `${origin}/api/admin/inbox?page=1&q=ayesha`;
      const result = await fetch(path, { headers: { Cookie } });
      assert.equal(result.status, 200);
      const inbox = await result.json();
      assert(inbox.total > 0 && inbox.items[0].recipient === 'ayesha@example.test');
      assert(!JSON.stringify(inbox).includes('validatedCode'));
      assert.equal((await fetch(path, { headers: { Cookie, 'X-Forwarded-For': '192.0.2.1' } })).status, 401);
      console.log('Local Test inbox and forwarded-session rejection passed.');
    },
  );
  await withServer(env, async (port) => {
    const reviewEnv = {
      ...env,
      CAMPAIGN_ADMIN_ENABLED: 'false',
      CAMPAIGN_COUNTER_ENABLED: 'false',
      CAMPAIGN_FINANCE_ENABLED: 'false',
      CAMPAIGN_DELIVERY_ENABLED: 'false',
      CAMPAIGN_WORKER_ENABLED: 'false',
      TEST_UPMIND_REVIEW_ONLY: 'true',
      TEST_VOUCHER_EMAIL_OWNER: 'upmind',
    };
    const contracts = async (tests) =>
      withServer(env, async (second) =>
        withServer(reviewEnv, async (review) => {
          for (const test of tests) {
            execFileSync('node', ['--import', 'tsx', `scripts/${test}.ts`], {
              ...options,
              timeout: 60000,
              env: {
                ...env,
                DRILL_ARTISAN: path.resolve('laravel/artisan'),
                DRILL_AUTH_PORT: String(port),
                DRILL_SECOND_PORT: String(second),
                DRILL_REVIEW_PORT: String(review),
              },
            });
          }
          console.log('Laravel contracts passed:', tests.join(', '));
        }),
      );
    await contracts(['campaign-contract', 'counter-contract', 'finance-contract']);
    const worker = () =>
      execFileSync('php', ['artisan', 'campaign:deliver'], {
        env,
        cwd: path.resolve('laravel'),
        encoding: 'utf8',
        timeout: 30000,
      });
    console.log(worker().trim());
    const run = (program, args) =>
      execFileSync(program, args, {
        ...options,
        timeout: 120000,
        env: { ...env, DRILL_AUTH_PORT: String(port), DRILL_ARTISAN: path.resolve('laravel/artisan') },
      });
    run('node', ['--import', 'tsx', 'scripts/auth-contract.ts']);
    console.log('Laravel authentication contracts passed.');
    for (const task of ['test:browser', 'test:browser:phase3', 'test:browser:phase6']) {
      const output = run('npm', ['run', task]);
      console.log('Laravel browser', task, output.trim().split('\n').at(-1));
    }
    await contracts(['delivery-contract', 'admin-contract']);
    run('node', ['--import', 'tsx', 'scripts/admin-browser.ts']);
    console.log('Laravel dashboard, staff and audit browser checks passed.');
  });
}
