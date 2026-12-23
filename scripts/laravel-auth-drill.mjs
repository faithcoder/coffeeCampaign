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

export async function authDrill(options, root) {
  const env = {
    ...options.env,
    APP_ENV: 'testing',
    APP_DEBUG: 'false',
    APP_CONFIG_CACHE: path.join(root, 'no-cache.php'),
    APP_KEY: `base64:${randomBytes(32).toString('base64')}`,
    LOG_CHANNEL: 'stderr',
    DB_CONNECTION: 'mysql',
    DB_HOST: 'localhost',
    DB_SOCKET: options.env.TEST_DATABASE_SOCKET,
    DB_DATABASE: 'coffee_test',
    DB_USERNAME: 'root',
    DB_PASSWORD: '',
    DB_URL: '',
    CAMPAIGN_AUTH_ENABLED: 'true',
    CAMPAIGN_COUNTER_ENABLED: 'true',
    CAMPAIGN_FINANCE_ENABLED: 'true',
    CAMPAIGN_MANAGEMENT_ENABLED: 'true',
    INVOICE_INTAKE_ENABLED: 'true',
    LARAVEL_STORAGE_PATH: path.join(root, 'laravel-storage'),
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
    LEGACY_SCRYPT_ENABLED: 'true',
    CACHE_STORE: 'array',
    SESSION_DRIVER: 'array',
  };
  await withServer(env, async (port) => {
    const reviewEnv = {
      ...env,
      CAMPAIGN_COUNTER_ENABLED: 'false',
      CAMPAIGN_FINANCE_ENABLED: 'false',
      TEST_UPMIND_REVIEW_ONLY: 'true',
      TEST_VOUCHER_EMAIL_OWNER: 'upmind',
    };
    await withServer(env, async (second) =>
      withServer(reviewEnv, async (review) => {
        for (const test of ['campaign-contract', 'counter-contract', 'finance-contract']) {
          execFileSync('node', ['--import', 'tsx', `scripts/${test}.ts`], {
            ...options,
            timeout: 60000,
            env: {
              ...options.env,
              DRILL_AUTH_PORT: String(port),
              DRILL_SECOND_PORT: String(second),
              DRILL_REVIEW_PORT: String(review),
            },
          });
        }
        console.log(
          'Laravel campaigns, permissions, branch isolation, concurrent issuance, redemption, receipts and payouts passed.',
        );
      }),
    );
    const run = (program, args) =>
      execFileSync(program, args, {
        ...options,
        timeout: 120000,
        env: { ...options.env, DRILL_AUTH_PORT: String(port) },
      });
    run('node', ['--import', 'tsx', 'scripts/auth-contract.ts']);
    console.log('Laravel authentication contracts passed.');
    for (const task of ['test:browser', 'test:browser:phase3', 'test:browser:phase6']) {
      const output = run('npm', ['run', task]);
      console.log('Laravel browser', task, output.trim().split('\n').at(-1));
    }
  });
}
