import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:https';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import nodemailer from 'nodemailer';
import { SMTPServer } from 'smtp-server';
import { sampleEnvelope } from '../server/provider-check.js';
import { render } from '../server/templates.js';
import { certificate, host, servername } from './loopback.js';

for (const secure of [true, false])
  test(`Loopback SMTP ${secure ? 'TLS' : 'STARTTLS'} authenticates and receives one sample`, async () => {
    const pair = await certificate(),
      password = randomUUID();
    const received: string[] = [];
    const server = new SMTPServer({
      ...pair,
      secure,
      disableReverseLookup: true,
      allowInsecureAuth: false,
      onAuth(auth, session, done) {
        if (!session.secure || auth.username !== 'fixture' || auth.password !== password)
          return done(new Error('Unauthorized'));
        done(null, { user: 'fixture' });
      },
      onData(stream, session, done) {
        let body = '';
        stream.on('data', (chunk) => {
          body += chunk.toString();
        });
        stream.on('end', () => {
          received.push(body);
          done(null, 'Accepted');
        });
      },
    });
    try {
      server.listen(0, host);
      await once(server.server, 'listening');
      const port = (server.server.address() as AddressInfo).port;
      const send = (pass: string) => {
        const client = nodemailer.createTransport({
          host,
          port,
          secure,
          requireTLS: true,
          name: servername,
          auth: { user: 'fixture', pass },
          tls: { ca: pair.cert, servername, rejectUnauthorized: true },
          connectionTimeout: 3000,
          socketTimeout: 5000,
          greetingTimeout: 3000,
        });
        const sample = sampleEnvelope(
          'email',
          'sender@example.test',
          render('email_login', 'Code {code}', { code: '000000' }),
        );
        assert.equal(sample.channel, 'email');
        return client.sendMail(sample.mail);
      };
      await assert.rejects(send('wrong'), { code: 'EAUTH' });
      const result = await send(password);
      assert.deepEqual(result.accepted, ['preview@example.test']);
      assert.equal(result.envelope.from, 'sender@example.test');
      assert.equal(received.length, 1);
      assert.match(received[0], /Code 000000/);
      assert.ok(!received[0].includes(password));
    } finally {
      await new Promise<void>((resolve) => server.close(resolve));
    }
  });

test('Fictional SMS HTTPS contract preserves the delivery key after a 503 response', async () => {
  const pair = await certificate(),
    token = randomUUID(),
    id = randomUUID();
  const accepted = new Set<string>();
  let attempts = 0;
  const server = createServer(pair, async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    if (
      req.method !== 'POST' ||
      req.url !== '/messages' ||
      req.headers['idempotency-key'] !== id ||
      req.headers['content-type'] !== 'application/json' ||
      payload.sender !== 'Coffee' ||
      payload.to !== '+12025550123' ||
      payload.message !== 'Code 000000' ||
      body.includes(token)
    ) {
      res.writeHead(400).end();
      return;
    }
    accepted.add(id);
    res.writeHead(++attempts === 1 ? 503 : 202).end();
  });
  try {
    server.listen(0, host);
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const sample = sampleEnvelope('sms', 'Coffee', render('sms_login', 'Code {code}', { code: '000000' }));
    assert.equal(sample.channel, 'sms');
    const send = (key: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const req = request(
          {
            host,
            port,
            servername,
            ca: pair.cert,
            method: 'POST',
            path: '/messages',
            signal: AbortSignal.timeout(5000),
            headers: {
              authorization: `Bearer ${key}`,
              'content-type': 'application/json',
              'idempotency-key': id,
            },
          },
          (response) => {
            response.resume();
            resolve(response.statusCode);
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify(sample.sms));
      });
    assert.equal(await send('wrong'), 401);
    assert.equal(await send(token), 503);
    assert.equal(await send(token), 202);
    assert.equal(attempts, 2);
    assert.equal(accepted.size, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
