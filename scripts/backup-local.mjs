// Run with Test writers stopped. Do not put database credentials in arguments or backup files.
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, cp, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readConfig } from '../dist/server/config.js';
process.umask(0o077);
const config = readConfig();
const db = new URL(config.databaseUrl);
if (
  !process.env.TEST_DATABASE_SOCKET ||
  !['localhost', '127.0.0.1'].includes(db.hostname) ||
  !/^\/[a-zA-Z0-9_]+$/.test(db.pathname)
)
  throw Error('A local Test schema and socket are required.');
const root = path.resolve('private/backups');
if (root === config.storage || root.startsWith(config.storage + path.sep))
  throw Error('Choose a separate backup root.');
await mkdir(root, { recursive: true });
const dir = await mkdtemp(`${root}/test-`);
const sql = `${dir}/database.sql`;
execFileSync(
  'mysqldump',
  [
    '--no-defaults',
    '--protocol=SOCKET',
    `--socket=${process.env.TEST_DATABASE_SOCKET}`,
    `--user=${decodeURIComponent(db.username)}`,
    '--single-transaction',
    '--hex-blob',
    '--no-tablespaces',
    '--set-gtid-purged=OFF',
    `--result-file=${sql}`,
    db.pathname.slice(1),
  ],
  {
    env: {
      PATH: process.env.PATH,
      MYSQL_PWD: decodeURIComponent(db.password),
      MYSQL_TEST_LOGIN_FILE: `${dir}/no-login`,
    },
  },
);
if ((await stat(sql)).size < 1000) throw Error('Backup incomplete');
await cp(config.storage, `${dir}/storage`, { recursive: true });
await writeFile(`${dir}/complete`, new Date().toISOString());
console.log(`Private Test snapshot completed at ${dir}`);
