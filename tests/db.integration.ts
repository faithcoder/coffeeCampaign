import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { issue } from '../server/issuance.js';
import { signInvoice } from '../server/domain/signature.js';
import { rows } from '../server/sql.js';
import { createIntent, commitRedemption } from '../server/redemption.js';
import { runTestWorker } from '../server/deliveries.js';
import { createApp } from '../server/app.js';
import type { AddressInfo } from 'node:net';
test('Real MySQL: concurrent issuance, redemption, ownership and local delivery', async () => {
  const pool = openDatabase();
  const invoiceNumber = `TEST-${randomUUID()}`;
  const email = `${randomUUID()}@example.test`;
  const request = {
    invoiceNumber,
    email,
    phone: '01700000000',
    validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
  };
  try {
    const issued = await Promise.all(Array.from({ length: 8 }, () => issue(pool, request)));
    assert.equal(issued.filter((x) => x.code === 201).length, 1);
    assert.equal(issued.filter((x) => x.code === 200).length, 7);
    const [voucher] = await rows(
      pool,
      'SELECT v.* FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id WHERE r.invoice_number=?',
      [invoiceNumber],
    );
    const [outlet] = await rows(
      pool,
      'SELECT outlet_id FROM voucher_outlets WHERE voucher_id=? ORDER BY outlet_id',
      [voucher.id],
    );
    await assert.rejects(
      () =>
        issue(pool, {
          ...request,
          email: 'other@example.test',
          validatedCode: signInvoice(invoiceNumber, 'other@example.test', process.env.TEST_SIGNING_SECRET!),
        }),
      { code: 'invoice_used' },
    );
    await assert.rejects(() => createIntent(pool, randomUUID(), voucher.id, outlet.outlet_id, '400', true), {
      code: 'unavailable',
    });
    const intents = await Promise.all(
      [1, 2].map(() => createIntent(pool, voucher.user_id, voucher.id, outlet.outlet_id, '400', true)),
    );
    const actor = { id: voucher.user_id, role: 'customer' };
    const keys = [randomUUID(), randomUUID()];
    const confirmations = await Promise.allSettled(
      intents.map((intent, index) => commitRedemption(pool, actor, intent.id, keys[index], '246810')),
    );
    assert.equal(confirmations.filter((x) => x.status === 'fulfilled').length, 1);
    const winner = confirmations.findIndex((x) => x.status === 'fulfilled');
    const result = (
      confirmations[winner] as PromiseFulfilledResult<Awaited<ReturnType<typeof commitRedemption>>>
    ).value;
    assert.equal(Number(result.discount_poisha), 40000);
    assert.equal(Number(result.forfeited_poisha), 10000);
    assert.equal(
      (await commitRedemption(pool, actor, intents[winner].id, keys[winner], '246810')).id,
      result.id,
    );
    assert.equal(
      (await rows(pool, 'SELECT * FROM settlement_entries WHERE redemption_id=?', [result.id])).length,
      1,
    );
    const [job] = await rows(pool, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
      `redemption:${result.id}`,
    ]);
    assert.equal(job.payload.redemption.discountAmount, '400.00');
    assert.equal(job.payload.redemption.customerPaid, '0.00');
    await Promise.all([runTestWorker(pool), runTestWorker(pool)]);
    await runTestWorker(pool);
    assert.equal(
      (await rows(pool, 'SELECT * FROM fake_upmind_events WHERE reference=?', [result.reference])).length,
      1,
    );
  } finally {
    await pool.end();
  }
});
test('Real MySQL: OTP single use, CSRF and authenticated voucher ownership', async () => {
  const previous = process.env.TRUSTED_PROXY_CIDRS;
  process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
  const ip = `198.18.${randomInt(1, 255)}.${randomInt(1, 255)}`;
  const pool = openDatabase();
  const app = createApp(pool);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const email = `${randomUUID()}@example.test`;
  const id = randomUUID();
  try {
    await pool.execute('INSERT INTO users (id,email,name) VALUES (?,?,?)', [id, email, 'Test customer']);
    const send = await fetch(`${base}/api/auth/request`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': ip, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(send.status, 200);
    const challenge = await send.json();
    await runTestWorker(pool);
    const [message] = await rows(pool, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
      `otp:${challenge.challengeId}`,
    ]);
    const body = JSON.stringify({ challengeId: challenge.challengeId, code: message.payload.code });
    const verify = await fetch(`${base}/api/auth/verify`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': ip, 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(verify.status, 200);
    const cookie = verify.headers.get('set-cookie')!.split(';')[0];
    const session = await verify.json();
    const repeated = await fetch(`${base}/api/auth/verify`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': ip, 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(repeated.status, 401);
    const list = await fetch(`${base}/api/vouchers`, { headers: { Cookie: cookie } });
    assert.deepEqual(await list.json(), []);
    const denied = await fetch(`${base}/api/logout`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(denied.status, 403);
    const logout = await fetch(`${base}/api/logout`, {
      method: 'POST',
      headers: { Cookie: cookie, 'X-CSRF-Token': session.csrf },
    });
    assert.equal(logout.status, 200);
    const expired = await fetch(`${base}/api/me`, { headers: { Cookie: cookie } });
    assert.equal(expired.status, 401);
  } finally {
    if (previous === undefined) delete process.env.TRUSTED_PROXY_CIDRS;
    else process.env.TRUSTED_PROXY_CIDRS = previous;
    await new Promise<void>((r) => server.close(() => r()));
    await pool.end();
  }
});

test('Real MySQL: durable retry timing and exhaustion stay local', async () => {
  const { enqueue, retryDelays } = await import('../server/deliveries.js');
  const pool = openDatabase();
  const key = `retry:${randomUUID()}`;
  try {
    await enqueue(pool, key, 'email', { to: 'retry@example.test', testFailures: 1 });
    const now = new Date(Date.now() + 1000);
    await runTestWorker(pool, now);
    let [job] = await rows(pool, 'SELECT * FROM delivery_outbox WHERE delivery_key=?', [key]);
    assert.equal(job.attempts, 1);
    assert.equal(job.state, 'pending');
    await runTestWorker(pool, new Date(now.getTime() + 59000));
    [job] = await rows(pool, 'SELECT * FROM delivery_outbox WHERE delivery_key=?', [key]);
    assert.equal(job.attempts, 1);
    await runTestWorker(pool, new Date(now.getTime() + 60000));
    [job] = await rows(pool, 'SELECT * FROM delivery_outbox WHERE delivery_key=?', [key]);
    assert.equal(job.state, 'delivered');
    assert.equal(job.attempts, 2);
    const failure = `failure:${randomUUID()}`;
    await enqueue(pool, failure, 'email', { to: 'failure@example.test', testFailures: 99 });
    let time = now.getTime();
    for (let attempt = 0; attempt < 8; attempt++) {
      await runTestWorker(pool, new Date(time));
      time += (retryDelays[attempt] ?? 86400) * 1000;
    }
    const [exhausted] = await rows(pool, 'SELECT state,attempts FROM delivery_outbox WHERE delivery_key=?', [
      failure,
    ]);
    assert.equal(exhausted.state, 'failed');
    assert.equal(exhausted.attempts, 8);
  } finally {
    await pool.end();
  }
});

test('Real MySQL: receipt hold and competing payout reservations', async () => {
  const { hash } = await import('../server/security.js');
  const pool = openDatabase();
  const server = createApp(pool).listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const adminId = randomUUID(),
    token = randomUUID(),
    csrf = randomUUID();
  try {
    await pool.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      adminId,
      `${adminId}@example.test`,
      'Test Admin',
    ]);
    await pool.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(token), adminId, csrf],
    );
    const post = async (path: string, body: unknown) =>
      fetch(base + path, {
        method: 'POST',
        headers: {
          Cookie: `campaign_test_session=${token}`,
          'X-CSRF-Token': csrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    const invoiceNumber = `PAYOUT-${randomUUID()}`,
      email = `${randomUUID()}@example.test`;
    await issue(pool, {
      invoiceNumber,
      email,
      phone: '01700000000',
      validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
    });
    const [voucher] = await rows(
      pool,
      'SELECT v.* FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id WHERE r.invoice_number=?',
      [invoiceNumber],
    );
    const [outlet] = await rows(pool, 'SELECT outlet_id FROM voucher_outlets WHERE voucher_id=?', [
      voucher.id,
    ]);
    const intent = await createIntent(pool, voucher.user_id, voucher.id, outlet.outlet_id, '400', true);
    const redeemed = await commitRedemption(
      pool,
      { id: voucher.user_id, role: 'customer' },
      intent.id,
      randomUUID(),
      '246810',
    );
    const payload = { partnerId: redeemed.partner_id, redemptionIds: [redeemed.id] };
    const held = await post('/api/admin/payouts', payload);
    assert.equal(held.status, 409);
    const receipt = randomUUID();
    await pool.execute('INSERT INTO receipts (id,redemption_id,filename) VALUES (?,?,?)', [
      receipt,
      redeemed.id,
      `${receipt}.jpg`,
    ]);
    const reviewed = await post(`/api/admin/receipts/${receipt}/review`, {
      status: 'approved',
      reason: 'Fictional fixture matched',
    });
    assert.equal(reviewed.status, 200);
    for (const bill of ['500', '900']) {
      const number = `SAMPLE-${randomUUID()}`,
        address = `${randomUUID()}@example.test`;
      await issue(pool, {
        invoiceNumber: number,
        email: address,
        phone: '01700000000',
        validatedCode: signInvoice(number, address, process.env.TEST_SIGNING_SECRET!),
      });
      const [sample] = await rows(
        pool,
        'SELECT v.* FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id WHERE r.invoice_number=?',
        [number],
      );
      const visit = await createIntent(pool, sample.user_id, sample.id, outlet.outlet_id, bill, true);
      const result = await commitRedemption(
        pool,
        { id: sample.user_id, role: 'customer' },
        visit.id,
        randomUUID(),
        '246810',
      );
      const image = randomUUID();
      await pool.execute('INSERT INTO receipts (id,redemption_id,filename) VALUES (?,?,?)', [
        image,
        result.id,
        `${image}.jpg`,
      ]);
      assert.equal(
        (await post(`/api/admin/receipts/${image}/review`, { status: 'approved', reason: 'Sample totals' }))
          .status,
        200,
      );
      payload.redemptionIds.push(result.id);
    }
    const second = randomUUID(),
      secondToken = randomUUID(),
      secondCsrf = randomUUID();
    await pool.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      second,
      `${second}@example.test`,
      'Second Test Admin',
    ]);
    await pool.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(secondToken), second, secondCsrf],
    );
    const raced = await Promise.all([
      post('/api/admin/payouts', payload),
      fetch(`${base}/api/admin/payouts`, {
        method: 'POST',
        headers: {
          Cookie: `campaign_test_session=${secondToken}`,
          'X-CSRF-Token': secondCsrf,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }),
    ]);
    assert.deepEqual(raced.map((r) => r.status).sort(), [201, 409]);
    const batch = await raced.find((r) => r.status === 201)!.json();
    const [totals] = await rows(
      pool,
      'SELECT SUM(i.amount_poisha) payable,SUM(r.due_poisha) due FROM payout_items i JOIN redemptions r ON r.id=i.redemption_id WHERE batch_id=?',
      [batch.id],
    );
    assert.equal(Number(totals.payable), 140000);
    assert.equal(Number(totals.due), 40000);
    const sharp = (await import('sharp')).default;
    const bytes = await sharp({ create: { width: 180, height: 180, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const today = new Date(Date.now() + 21600000).toISOString().slice(0, 10);
    const reference = randomUUID(),
      headers = { Cookie: `campaign_test_session=${token}`, 'X-CSRF-Token': csrf };
    const path = `/api/admin/payouts/${batch.id}`;
    async function pay(date = today, image: Buffer | null = bytes) {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        method: 'manual',
        reference,
        confirmed: 'yes',
        reason: 'Test proof',
        transferDate: date,
      }))
        form.append(key, value);
      if (image) form.append('proof', new Blob([new Uint8Array(image)]), 'proof.png');
      return fetch(`${base + path}/payment`, { method: 'POST', headers, body: form });
    }
    assert.equal((await pay()).status, 409);
    assert.equal((await post(`${path}/action`, { action: 'approve', reason: 'Test approval' })).status, 200);
    assert.equal(
      (await post(`${path}/action`, { action: 'record_test_payment', reason: 'Legacy bypass' })).status,
      422,
    );
    assert.equal((await pay('2099-01-01')).status, 422);
    assert.equal((await pay(today, null)).status, 422);
    assert.equal((await pay(today, Buffer.from('invalid'))).status, 422);
    const confirms = await Promise.all([pay(), pay()]);
    assert.deepEqual(confirms.map((r) => r.status).sort(), [200, 409], await confirms[0].text());
    assert.equal((await fetch(`${base + path}/proof`)).status, 401);
    const proof = await fetch(`${base + path}/proof`, { headers });
    assert.equal(proof.status, 200);
    assert.equal((await sharp(Buffer.from(await proof.arrayBuffer())).metadata()).format, 'jpeg');
    const adjustment = `/api/admin/redemptions/${redeemed.id}/adjustments`;
    const correction = { key: randomUUID(), delta: -1000, reason: 'Test reconciliation' };
    assert.equal((await post(adjustment, correction)).status, 201);
    assert.equal((await post(adjustment, correction)).status, 409);
    assert.equal((await post(adjustment, { ...correction, key: randomUUID(), delta: -40000 })).status, 422);
    const statement = await (
      await fetch(`${base}/api/history?search=${redeemed.reference}`, { headers })
    ).json();
    assert.equal(statement.total, 1);
    assert.equal(Number(statement.totals.paid), 40000);
    assert.equal(Number(statement.totals.adjustment), -1000);
    assert.equal(statement.items[0].transfer_date, today);
    assert.equal(
      (
        await rows(pool, "SELECT id FROM audit_events WHERE action='settlement.adjusted' AND entity_id=?", [
          redeemed.id,
        ])
      ).length,
      1,
    );
    const partner = randomUUID(),
      partnerToken = randomUUID();
    await pool.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'partner')", [
      partner,
      `${partner}@example.test`,
      'Statement Test',
    ]);
    await pool.execute('INSERT INTO memberships(user_id,outlet_id) VALUES (?,?)', [
      partner,
      outlet.outlet_id,
    ]);
    await pool.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(partnerToken), partner, randomUUID()],
    );
    const partnerSession = { headers: { Cookie: `campaign_test_session=${partnerToken}` } };
    assert.equal((await fetch(`${base + path}/proof`, partnerSession)).status, 403);
    const csv = await (
      await fetch(`${base}/api/history/export?search=${redeemed.reference}`, partnerSession)
    ).text();
    assert.ok(csv.includes(today) && csv.includes('-10.00') && !csv.includes(reference));
    const [original] = await rows(
      pool,
      'SELECT r.discount_poisha,i.amount_poisha FROM redemptions r JOIN payout_items i ON i.redemption_id=r.id WHERE r.id=?',
      [redeemed.id],
    );
    assert.equal(Number(original.discount_poisha), 40000);
    assert.equal(Number(original.amount_poisha), 40000);
    assert.equal(
      (
        await post(`/api/admin/payouts/${batch.id}/action`, {
          action: 'cancel',
          reason: 'Invalid cancellation',
        })
      ).status,
      409,
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await pool.end();
  }
});
