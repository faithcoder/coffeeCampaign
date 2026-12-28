import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const load = (name) => import(pathToFileURL(path.resolve('dist/server', `${name}.js`)).href);
const { createApp } = await load('app');
const { openDatabase } = await load('db');
const pool = openDatabase();
const server = createApp(pool).listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (route, status = 200) => {
    const response = await fetch(base + route, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, status, route);
    return response;
  };
  const health = await (await get('/api/health')).json();
  assert.equal(health.mode, 'test');
  assert.equal(health.liveEnabled, false);
  if (process.argv.includes('--unmigrated')) {
    await get('/api/ready', 503);
  } else {
    assert.equal((await (await get('/api/ready')).json()).status, 'ready');
    assert.equal((await (await get('/api/auth/local-admin')).json()).enabled, false);
    const html = await (await get('/dashboard')).text();
    assert.equal(html, await readFile('dist/web/index.html', 'utf8'));
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)].map(
      (match) => match[1],
    );
    for (const ext of ['.js', '.css']) assert.ok(assets.some((file) => file.endsWith(ext)));
    for (const file of assets)
      assert.deepEqual(Buffer.from(await (await get(file)).arrayBuffer()), await readFile(`dist/web${file}`));
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
}
