import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';

test('Local demo login is restricted to one seeded admin and direct same-origin Test requests', async () => {
  const db = openDatabase(),
    server = createApp(db).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = String((server.address() as AddressInfo).port),
    base = `http://127.0.0.1:${port}`;
  const prior = { ...process.env };
  const config = {
    APP_MODE: 'test',
    NODE_ENV: 'development',
    LOCAL_DEMO_ADMIN: 'true',
    HOST: '127.0.0.1',
    PORT: port,
    APP_URL: base,
    TRUSTED_PROXY_CIDRS: '',
  };
  const url = `${base}/api/auth/local-admin`,
    email = 'admin@example.test';
  const login = (address = email, headers: Record<string, string> = {}) =>
    fetch(url, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ email: address }),
    });
  try {
    Object.assign(process.env, config);
    for (const override of [
      { LOCAL_DEMO_ADMIN: 'false' },
      { NODE_ENV: 'production' },
      { APP_MODE: 'live' },
      { TRUSTED_PROXY_CIDRS: '127.0.0.0/8' },
      { HOST: '0.0.0.0' },
      { APP_URL: 'https://demo.example.test' },
    ]) {
      Object.assign(process.env, config, override);
      assert.equal((await login()).status, 403);
    }
    Object.assign(process.env, config);
    assert.equal((await login('partner@example.test')).status, 422);
    for (const headers of [
      { Origin: 'https://example.test' },
      { Origin: '' },
      { 'X-Forwarded-For': '192.0.2.1' },
      { 'CF-Connecting-IP': '192.0.2.1' },
    ] as Record<string, string>[])
      assert.equal((await login(email, headers)).status, 403);
    const result = await login();
    assert.equal(result.status, 200);
    const cookie = result.headers.get('set-cookie')!.split(';')[0],
      { csrf } = await result.json();
    const me = () => fetch(`${base}/api/me`, { headers: { cookie } });
    const inbox = await fetch(`${base}/api/admin/inbox?page=1&q=`, { headers: { cookie } });
    assert.equal(inbox.status, 200);
    assert.ok(!(await inbox.text()).includes('validatedCode'));
    const session = await (await me()).json();
    assert.equal(session.user.role, 'admin');
    assert.equal(session.user.email, email);
    assert.equal(
      (await fetch(`${base}/api/logout`, { method: 'POST', headers: { cookie, Origin: base } })).status,
      403,
    );
    process.env.LOCAL_DEMO_ADMIN = 'false';
    assert.equal((await me()).status, 401);
    process.env.LOCAL_DEMO_ADMIN = 'true';
    assert.equal(
      (
        await fetch(`${base}/api/logout`, {
          method: 'POST',
          headers: { cookie, Origin: base, 'X-CSRF-Token': csrf },
        })
      ).status,
      200,
    );
    assert.equal((await me()).status, 401);
  } finally {
    for (const key of Object.keys(config)) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
    await new Promise<void>((r) => server.close(() => r()));
    await db.end();
  }
});
