import 'dotenv/config';
import ipaddr from 'ipaddr.js';
import { isAbsolute } from 'node:path';
import { access, constants } from 'node:fs/promises';

const env = process.env;
function requireSetting(valid, name) {
  if (!valid) throw new Error(`Check ${name} in the Enhance Test environment.`);
}
requireSetting(env.APP_URL === 'https://campaign.eyhost.top', 'APP_URL');
requireSetting(
  env.APP_MODE === 'test' && env.NODE_ENV === 'production' && env.LOCAL_DEMO_ADMIN === 'false',
  'APP_MODE, NODE_ENV and LOCAL_DEMO_ADMIN',
);
requireSetting(env.HOST === '0.0.0.0' && env.PORT === '3001', 'HOST and PORT');
requireSetting(
  /^[a-f0-9]{64}$/.test(env.TEST_ENCRYPTION_KEY) &&
    env.TEST_SIGNING_SECRET?.length >= 32 &&
    env.TEST_SIGNING_SECRET !== env.TEST_ENCRYPTION_KEY,
  'Test keys',
);
requireSetting(isAbsolute(env.TEST_STORAGE_ROOT || ''), 'TEST_STORAGE_ROOT');
await access(env.TEST_STORAGE_ROOT, constants.W_OK | constants.X_OK);
const database = URL.parse(env.TEST_DATABASE_URL);
requireSetting(
  database?.protocol === 'mysql:' &&
    database.username &&
    database.password &&
    database.pathname.length > 1 &&
    !database.href.includes('replace_'),
  'TEST_DATABASE_URL',
);
for (const range of (env.TRUSTED_PROXY_CIDRS || '').split(',')) {
  requireSetting(
    ipaddr.isValidCIDR(range.trim()) && ipaddr.parseCIDR(range.trim())[1] > 0,
    'TRUSTED_PROXY_CIDRS',
  );
}
await import('./release-smoke.mjs');
await import('../dist/server/check-operations.js');
