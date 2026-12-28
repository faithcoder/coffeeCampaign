import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:https';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { callbackRequest, receiveCallback } from '../server/callback.js';
import { openDatabase } from '../server/db.js';
import { signInvoice } from '../server/domain/signature.js';
import { rows } from '../server/sql.js';
import { certificate, host, servername } from './loopback.js';

test('Loopback HTTPS receiver verifies signed callbacks, refuses redirects and stores retries once', async () => {
  const pair = await certificate();
  const pool = openDatabase(),
    db = await pool.getConnection();
  let requests = 0;
  const server = createServer(pair, async (req, res) => {
    try {
      requests++;
      if (requests === 1) {
        res.writeHead(307, { location: '/unexpected' }).end();
        return;
      }
      if (
        req.method !== 'POST' ||
        req.url !== '/redemptions' ||
        req.headers['user-agent'] !== 'HostingCoffeeCampaign/1.0' ||
        req.headers['content-type'] !== 'application/json'
      ) {
        res.writeHead(400).end();
        return;
      }
      let body = '';
      for await (const part of req) body += part;
      const incoming = new Request('https://upmind.example.test/redemptions', { method: 'POST', body });
      res.writeHead(await receiveCallback(db, incoming)).end();
    } catch {
      res.writeHead(500).end();
    }
  });
  try {
    await db.beginTransaction();
    const reference = randomUUID(),
      email = `${randomUUID()}@example.test`,
      invoiceNumber = `HTTPS-${randomUUID()}`;
    await db.execute(
      'INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name) VALUES (?,?,?,?,?,?)',
      [randomUUID(), invoiceNumber, email, email, '01700000000', 'Local Test'],
    );
    server.listen(0, host);
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const payload = {
      event: 'voucher.redeemed',
      invoiceNumber,
      validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
      voucher: { offer: 'Coffee' },
      redemption: {
        reference,
        currency: 'BDT',
        billAmount: '400.00',
        discountAmount: '400.00',
        customerPaid: '0.00',
      },
    };
    async function send(data: typeof payload) {
      const outgoing = callbackRequest(data);
      const body = await outgoing.text();
      assert.equal(outgoing.redirect, 'error');
      return new Promise<number | undefined>((resolve, reject) => {
        // Pin the connection to the fixture. Never resolve or contact the logical endpoint.
        const req = request(
          {
            host,
            port,
            servername,
            ca: pair.cert,
            signal: outgoing.signal,
            method: outgoing.method,
            path: new URL(outgoing.url).pathname,
            headers: Object.fromEntries(outgoing.headers.entries()),
          },
          (res) => {
            res.resume();
            if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400)
              reject(new Error('Redirect blocked'));
            else resolve(res.statusCode);
          },
        );
        req.on('error', reject);
        req.end(body);
      });
    }
    await assert.rejects(send(payload), /Redirect blocked/);
    assert.equal(requests, 1);
    assert.equal(await send({ ...payload, validatedCode: '0'.repeat(64) }), 401);
    assert.equal(await send(payload), 200);
    assert.equal(await send(payload), 200);
    const stored = await rows(db, 'SELECT payload FROM fake_upmind_events WHERE reference=?', [reference]);
    assert.deepEqual(
      stored.map((row) => row.payload),
      [payload],
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.rollback();
    db.release();
    await pool.end();
  }
});
