import 'dotenv/config';
import path from 'node:path';
export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const mode = env.APP_MODE ?? 'test';
  // Live stays locked until the authentication, isolation and release gates pass.
  if (mode !== 'test') throw new Error('Live operation is not enabled in this development milestone.');
  const storage = path.resolve(env.TEST_STORAGE_ROOT ?? 'private/test');
  for (const publicRoot of [path.resolve('web'), path.resolve('dist/web')]) {
    if (storage === publicRoot || storage.startsWith(publicRoot + path.sep))
      throw new Error('Storage must be outside the web root.');
  }
  if (env.LIVE_STORAGE_ROOT && storage === path.resolve(env.LIVE_STORAGE_ROOT))
    throw new Error('Storage roots must differ.');
  if (env.TEST_DATABASE_URL && env.TEST_DATABASE_URL === env.LIVE_DATABASE_URL)
    throw new Error('Database URLs must differ.');
  const voucherEmailOwner = env.TEST_VOUCHER_EMAIL_OWNER ?? 'upmind';
  if (!['app', 'upmind'].includes(voucherEmailOwner)) throw new Error('Invalid Test voucher email owner.');
  return {
    voucherEmailOwner,
    mode: 'test' as const,
    storage,
    databaseUrl: env.TEST_DATABASE_URL,
    host: env.HOST ?? '127.0.0.1',
    port: Number(env.PORT ?? 3001),
  };
}
