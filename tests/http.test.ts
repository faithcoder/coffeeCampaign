import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import type { AddressInfo } from 'node:net';
test('Foundation exposes health but keeps unfinished APIs unavailable', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const health = await fetch(`${url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).mode, 'test');
    const integration = await fetch(`${url}/api/integrations/upmind/vouchers`, { method: 'POST' });
    assert.equal(integration.status, 503);
    assert.equal((await integration.json()).error, 'not_configured');
    assert.equal(app.get('trust proxy'), false);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('Readiness rechecks applied checksums and tolerates later additive migrations', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  const files = (await readdir('migrations')).filter((name) => name.endsWith('.sql'));
  const applied = await Promise.all(
    files.map(async (name) => ({
      name,
      checksum: createHash('sha256')
        .update(await readFile(`migrations/${name}`))
        .digest('hex'),
    })),
  );
  const pool = { query: async () => [applied] } as unknown as import('mysql2/promise').Pool;
  const server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const probe = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ready`);
    assert.equal((await probe()).status, 200);
    const last = applied.pop()!;
    assert.equal((await probe()).status, 503);
    applied.push({ ...last, checksum: '0'.repeat(64) });
    const mismatch = await probe();
    assert.equal(mismatch.status, 503);
    assert.deepEqual(await mismatch.json(), { status: 'unavailable' });
    applied.pop();
    applied.push(last, { name: 'later.sql', checksum: '1'.repeat(64) });
    assert.equal((await probe()).status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
