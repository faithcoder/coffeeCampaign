import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

async function withServer(env, exercise) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  await once(listener, 'close');
  if (env.LOCAL_DEMO_ADMIN === 'true') env = { ...env, APP_URL: `http://127.0.0.1:${port}` };
  const child = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: path.resolve('laravel'),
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
    INVOICE_INTAKE_ENABLED: 'true',
    LARAVEL_STORAGE_PATH: path.join(root, 'laravel-storage'),
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
    LEGACY_SCRYPT_ENABLED: 'true',
    CACHE_STORE: 'array',
    SESSION_DRIVER: 'array',
  };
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
      const login = await fetch(origin + '/api/auth/local-admin', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@example.test' }),
      });
      assert.equal(login.status, 200);
      const Cookie = login.headers.get('set-cookie').split(';')[0];
      const path = origin + '/api/admin/inbox?page=1&q=ayesha';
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
