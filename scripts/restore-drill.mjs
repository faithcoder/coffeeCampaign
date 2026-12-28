// Disposable, socket-only MySQL instance. Never connect to the configured app DB.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, readFile, writeFile, mkdtemp, rm, mkdir, symlink } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import mysql from 'mysql2/promise';

import { authDrill } from './laravel-auth-drill.mjs';
import { previousBuild } from './release.mjs';
import path from 'node:path';

const isolated = process.argv[2] === '--isolated';
const maria = isolated && process.argv.includes('--mariadb');
const driver = maria ? 'mariadb' : 'mysql';
const verifyLaravel = isolated && process.argv.includes('--laravel');
const previous = process.argv[2] === '--rollback' ? await previousBuild(process.argv[3]) : null;
process.umask(0o077);
const root = await mkdtemp('/tmp/coffee-drill-');
const socketPath = `${root}/mysql.sock`,
  data = `${root}/db`;
const key = () => randomBytes(32).toString('hex');
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: root,
  APP_MODE: 'test',
  TEST_VOUCHER_EMAIL_OWNER: 'app',
  APP_URL: 'http://127.0.0.1:3001',
  TEST_DATABASE_SOCKET: socketPath,
  TEST_ENCRYPTION_KEY: key(),
  TEST_SIGNING_SECRET: key(),
  DRILL_SCREENSHOTS: `${root}/shots`,
  DOTENV_CONFIG_PATH: `${root}/empty.env`,
  MYSQL_TEST_LOGIN_FILE: `${root}/no-login-file`,
};
const serverArgs = [
  '--no-defaults',
  `--datadir=${data}`,
  '--skip-networking',
  ...(maria ? [] : ['--mysqlx=OFF']),
  '--skip-log-bin',
  `--socket=${socketPath}`,
  `--pid-file=${root}/mysql.pid`,
  `--log-error=${root}/mysql.log`,
  ...(maria ? [`--secure-file-priv=${root}`] : ['--secure-file-priv=NULL']),
];
const cli = ['--no-defaults', '--protocol=SOCKET', `--socket=${socketPath}`, '--user=root'];
function run(program, args, options = {}) {
  return execFileSync(program, args, { env, timeout: 120000, maxBuffer: 32 * 1024 * 1024, ...options });
}
function app(script, schema = 'original', cwd = process.cwd(), args = []) {
  const childEnv = {
    ...env,
    TEST_DATABASE_URL: `mysql://root@localhost/${schema}`,
    TEST_STORAGE_ROOT: `${root}/${schema}`,
  };
  return run(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd,
    env: childEnv,
    encoding: 'utf8',
  });
}
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
async function snapshot(schema) {
  const db = await mysql.createConnection({ socketPath, user: 'root', database: schema, timezone: 'Z' });
  try {
    await db.query("SET time_zone='+00:00'");
    const [items] =
      await db.query(`SELECT r.reference,r.bill_poisha,r.discount_poisha,r.due_poisha,r.forfeited_poisha,
   v.state AS voucher,b.state AS batch,b.external_reference,i.amount_poisha,p.filename AS proof,c.filename AS receipt,
   f.payload AS callback FROM redemptions r JOIN vouchers v ON v.id=r.voucher_id
   JOIN payout_items i ON i.redemption_id=r.id JOIN payout_batches b ON b.id=i.batch_id
   JOIN payment_proofs p ON p.batch_id=b.id JOIN receipts c ON c.redemption_id=r.id AND c.status='approved'
   JOIN fake_upmind_events f ON f.reference=r.reference`);
    assert.equal(items.length, 1);
    const [item] = items;
    assert.equal(item.voucher, 'redeemed');
    assert.equal(item.batch, 'paid');
    assert.deepEqual(
      [
        item.bill_poisha,
        item.discount_poisha,
        item.due_poisha,
        item.forfeited_poisha,
        item.amount_poisha,
      ].map(Number),
      [40000, 40000, 0, 10000, 40000],
    );
    if (typeof item.callback === 'string') item.callback = JSON.parse(item.callback);
    assert.equal(item.callback.redemption.discountAmount, '400.00');
    const files = [];
    for (const [folder, name] of [
      ['proofs', item.proof],
      ['receipts', item.receipt],
    ]) {
      assert.match(name, /^[a-f0-9-]{36}\.jpg$/);
      const image = await readFile(`${root}/${schema}/${folder}/${name}`);
      assert.ok(image.length > 100);
      files.push(hash(image));
    }
    const [queue] = await db.query(
      'SELECT delivery_key,state,attempts FROM delivery_outbox ORDER BY delivery_key',
    );
    assert.ok(queue.length > 0 && queue.every((j) => j.state === 'delivered'));
    const [settings] = await db.query(
      'SELECT channel,revision,encrypted_secret FROM delivery_settings ORDER BY channel',
    );
    assert.equal(settings.length, 2);
    const [checks] = await db.query(
      "SELECT DISTINCT entity_id FROM audit_events WHERE action='delivery.checked'",
    );
    assert.deepEqual(checks.map((row) => row.entity_id).sort(), ['email', 'sms']);
    const [tables] = await db.query('SHOW TABLES');
    const counts = {};
    for (const table of tables) {
      const name = Object.values(table)[0];
      counts[name] = (await db.query('SELECT COUNT(*) n FROM ??', [name]))[0][0].n;
    }
    return {
      files,
      counts,
      queue,
      credentials: hash(JSON.stringify(settings)),
      ledger: hash(JSON.stringify(items)),
    };
  } finally {
    await db.end();
  }
}

let server;
try {
  await writeFile(env.DOTENV_CONFIG_PATH, '');
  if (maria)
    run('mariadb-install-db', [
      '--no-defaults',
      `--datadir=${data}`,
      '--auth-root-authentication-method=normal',
      '--skip-test-db',
    ]);
  else run('mysqld', [...serverArgs, '--initialize-insecure']);
  server = spawn(maria ? 'mariadbd' : 'mysqld', serverArgs, { env, stdio: 'ignore' });
  let connection;
  for (let i = 0; i < 150 && !connection; i++) {
    if (server.exitCode !== null) throw new Error('Temporary MySQL exited early');
    try {
      connection = await mysql.createConnection({ socketPath, user: 'root' });
    } catch {
      await delay(100);
    }
  }
  if (!connection) throw new Error('Temporary MySQL socket unavailable');
  try {
    const [[version]] = await connection.query('SELECT VERSION() AS engine');
    if (maria) assert.match(version.engine, /MariaDB/i);
    console.log('Disposable database', version.engine);
    const collation = maria ? 'utf8mb4_bin' : 'utf8mb4_0900_as_cs';
    for (const schema of isolated
      ? ['original', 'restored', 'regression', 'coffee_test', 'coffee_development', 'enhance_test']
      : ['original', 'restored'])
      await connection.query(`CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE ${collation}`, [schema]);
    if (maria && process.argv.includes('--enhance-github')) {
      await connection.query('CREATE DATABASE github_test CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
      run('bash', ['scripts/test-enhance-github.sh', root], { stdio: 'inherit', timeout: 300000 });
    }
  } finally {
    await connection.end();
  }
  app('scripts/release-smoke.mjs', 'original', process.cwd(), ['--unmigrated']);
  app('scripts/migrate.ts');
  app('scripts/seed-domain.ts');
  app('scripts/browser-check.ts');
  app('server/worker.ts');
  // Every writer has exited. Pair the database dump and private files at this point.
  const before = await snapshot('original');
  assert.equal(before.counts.payment_proofs, 1);
  assert.equal(before.counts.fake_upmind_events, 1);
  const dump = run(maria ? 'mariadb-dump' : 'mysqldump', [
    ...cli,
    '--single-transaction',
    '--hex-blob',
    ...(maria ? [] : ['--set-gtid-purged=OFF']),
    'original',
  ]);
  await writeFile(`${root}/db.sql`, dump);
  await cp(`${root}/original`, `${root}/backup`, { recursive: true });
  const backup = await readFile(`${root}/db.sql`);
  assert.equal(hash(backup), hash(dump));
  run(driver, [...cli, 'restored'], { input: backup });
  await cp(`${root}/backup`, `${root}/restored`, { recursive: true });
  app('scripts/migrate.ts', 'restored');
  assert.deepEqual(await snapshot('restored'), before);
  if (previous) {
    app(path.resolve('scripts/release-smoke.mjs'), 'restored', previous);
    assert.match(app('dist/server/worker.js', 'restored', previous), /Processed 0 (?:Test )?jobs/);
    assert.deepEqual(await snapshot('restored'), before);
  }
  app('scripts/release-smoke.mjs', 'restored');
  for (let pass = 0; pass < 2; pass++)
    assert.match(app('dist/server/worker.js', 'restored'), /Processed 0 (?:Test )?jobs/);
  assert.deepEqual(await snapshot('restored'), before);
  assert.deepEqual(JSON.parse(app('dist/server/check-operations.js', 'restored')).alerts, []);
  if (isolated) {
    // Keep screenshots, recovery artifacts and synthetic failure cases out of the preview.
    // Exercise the hosted Test startup checks against the restored, socket-only database.
    const operator = await mysql.createConnection({ socketPath, user: 'root' });
    const password = key();
    try {
      await operator.query("CREATE USER 'cafe_check'@'localhost' IDENTIFIED BY ?", [password]);
      await operator.query("GRANT SELECT ON restored.* TO 'cafe_check'@'localhost'");
    } finally {
      await operator.end();
    }
    if (verifyLaravel) {
      const verify = () =>
        run('php', ['artisan', 'campaign:verify'], {
          cwd: path.resolve('laravel'),
          encoding: 'utf8',
          env: {
            ...env,
            APP_CONFIG_CACHE: `${root}/unused.php`,
            APP_ENV: 'testing',
            APP_DEBUG: 'false',
            APP_KEY: `base64:${randomBytes(32).toString('base64')}`,
            DB_CONNECTION: driver,
            DB_HOST: 'localhost',
            DB_SOCKET: socketPath,
            DB_DATABASE: 'restored',
            DB_USERNAME: 'cafe_check',
            DB_PASSWORD: password,
            LOG_CHANNEL: 'stderr',
          },
        });
      assert.match(verify(), /Schema verified[.] Matched 1 redemptions[.]/);
      // Only the disposable restored copy is mutated. Laravel retains SELECT-only access.
      const fixture = await mysql.createConnection({ socketPath, user: 'root', database: 'restored' });
      try {
        await fixture.query('UPDATE settlement_entries SET payable_poisha = payable_poisha + 1');
        assert.throws(verify, { status: 1 });
        await fixture.query('UPDATE settlement_entries SET payable_poisha = payable_poisha - 1');
        const [[migration]] = await fixture.query(
          'SELECT name, checksum FROM schema_migrations ORDER BY name LIMIT 1',
        );
        await fixture.execute('UPDATE schema_migrations SET checksum = ? WHERE name = ?', [
          '0'.repeat(64),
          migration.name,
        ]);
        assert.throws(verify, { status: 1 });
        await fixture.execute('UPDATE schema_migrations SET checksum = ? WHERE name = ?', [
          migration.checksum,
          migration.name,
        ]);
        assert.match(verify(), /Schema verified/);
      } finally {
        await fixture.end();
      }
      console.log('Laravel verified the restored schema and paid redemption with SELECT-only access.');
    }
    const staging = run(process.execPath, ['scripts/enhance-check.mjs'], {
      encoding: 'utf8',
      env: {
        ...env,
        APP_URL: 'https://campaign.eyhost.top',
        NODE_ENV: 'production',
        LOCAL_DEMO_ADMIN: 'false',
        HOST: '0.0.0.0',
        PORT: '3001',
        TRUSTED_PROXY_CIDRS: '127.0.0.1/32',
        TEST_DATABASE_URL: `mysql://cafe_check:${password}@localhost/restored`,
        TEST_STORAGE_ROOT: `${root}/restored`,
      },
    });
    assert.deepEqual(JSON.parse(staging).alerts, []);
    console.log('Enhance Test preflight passed against restored database.');
    const workspace = `${root}/workspace`;
    await mkdir(`${workspace}/private`, { recursive: true });
    for (const entry of [
      'package.json',
      'tsconfig.json',
      'scripts',
      'server',
      'migrations',
      'dist',
      'tests',
      'web',
    ]) {
      await cp(entry, `${workspace}/${entry}`, { recursive: true });
    }
    await symlink(path.resolve('node_modules'), `${workspace}/node_modules`, 'dir');
    const options = {
      cwd: workspace,
      env: {
        ...env,
        TEST_DATABASE_URL: 'mysql://root@localhost/regression',
        TEST_STORAGE_ROOT: `${root}/regression`,
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    };
    if (verifyLaravel) {
      const auth = {
        ...options,
        env: {
          ...options.env,
          TEST_DATABASE_URL: 'mysql://root@localhost/coffee_test',
          TEST_STORAGE_ROOT: `${root}/auth`,
        },
      };
      run('npm', ['run', 'migrate'], auth);
      run('npm', ['run', 'seed'], auth);
      app('scripts/migrate.ts', 'coffee_development');
      app('scripts/seed-domain.ts', 'coffee_development');
      await authDrill(auth, root, driver);
    }
    for (const task of [
      'migrate',
      'seed',
      'test',
      'test:db',
      'test:browser:demo',
      'test:browser',
      'test:browser:phase3',
      'test:browser:phase6',
    ]) {
      const result = run('npm', ['run', task], options);
      console.log(task, result.match(/# pass [0-9]+/)?.[0] ?? result.trim().split('\n').at(-1));
    }
  }
  if (previous) console.log(`Rollback and roll-forward passed with archive ${path.basename(previous)}`);
  console.log(
    `Restore passed. Matched ${before.counts.schema_migrations} migrations, table counts, two evidence hashes, paid ledger and callback. Two worker restarts processed zero jobs.`,
  );
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const done = once(server, 'exit');
    server.kill('SIGTERM');
    await done;
  }
  await rm(root, { recursive: true, force: true });
}
