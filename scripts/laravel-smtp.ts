import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { SMTPServer } from 'smtp-server';
import { certificate, host } from '../tests/loopback.js';

const root = process.env.TMPDIR!;
assert(root.startsWith('/tmp/coffee-drill-') && process.env.TEST_DATABASE_SOCKET === `${root}/mysql.sock`);
const pair = await certificate();
const file = path.join(root, 'smtp.crt');
await writeFile(file, pair.cert, { mode: 0o600 });
for (const secure of [true, false]) {
  const password = randomUUID();
  let accepted = 0,
    messages = 0;
  const server = new SMTPServer({
    ...pair,
    secure,
    disableReverseLookup: true,
    allowInsecureAuth: false,
    onAuth(auth, session, done) {
      if (!session.secure || auth.username !== 'fixture' || auth.password !== password)
        return done(new Error('Unauthorized'));
      accepted++;
      done(null, { user: 'fixture' });
    },
    onData(stream, session, done) {
      assert(session.secure);
      let body = '';
      stream.on('data', (part) => {
        body += part.toString();
      });
      stream.on('end', () => {
        assert.match(body, /Loopback only/);
        messages++;
        done();
      });
    },
  });
  try {
    server.listen(0, host);
    await once(server.server, 'listening');
    const port = (server.server.address() as AddressInfo).port;
    for (const [secret, send] of [
      ['wrong', false],
      [password, false],
      [password, true],
    ] as const) {
      const php = spawn('php', ['laravel/tests/SmtpFixture.php'], {
        stdio: ['pipe', 'ignore', 'inherit'],
        timeout: 15000,
      });
      php.stdin.end(JSON.stringify([port, secure, file, secret, send]));
      const [status] = await once(php, 'exit');
      assert.equal(status, secret === password ? 0 : 1);
      assert.equal(messages, send ? 1 : 0);
    }
    assert.equal(accepted, 2);
  } finally {
    await new Promise<void>((resolve) => server.close(resolve));
  }
}
