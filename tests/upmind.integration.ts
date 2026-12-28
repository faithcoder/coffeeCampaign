import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { rows } from '../server/sql.js';
import { signInvoice } from '../server/domain/signature.js';
import { hash } from '../server/security.js';
import { runTestWorker, enqueue } from '../server/deliveries.js';
test('Upmind HTTP contract: issuance, replay, validation, review, rejection and configuration', async () => {
  const db = openDatabase();
  process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    ip = `198.18.${randomInt(1, 255)}.${randomInt(1, 255)}`;
  const secret = process.env.TEST_SIGNING_SECRET!;
  const email = `api-${randomUUID()}@example.test`,
    invoiceNumber = `API-${randomUUID()}`;
  const body = {
    email,
    invoiceNumber,
    phone: '01700000000',
    validatedCode: signInvoice(invoiceNumber, email, secret),
  };
  async function post(payload: unknown) {
    const response = await fetch(`${base}/api/integrations/upmind/vouchers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify(payload),
    });
    return {
      status: response.status,
      data: await response.json(),
      retry: response.headers.get('retry-after'),
    };
  }
  const previousOwner = process.env.TEST_VOUCHER_EMAIL_OWNER;
  try {
    delete process.env.TEST_VOUCHER_EMAIL_OWNER;
    const issued = await post(body);
    assert.equal(issued.status, 201);
    assert.equal(issued.data.status, 'issued');
    assert.ok(issued.data.loginUrl.endsWith('/dashboard'));
    assert.equal(issued.data.voucher.code, undefined);
    const repeated = await post(body);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.data.status, 'already_issued');
    assert.deepEqual(repeated.data.voucher, issued.data.voucher);
    assert.equal((await post({ ...body, validatedCode: '0'.repeat(64) })).status, 401);
    assert.equal(
      (await post({ ...body, email: 'other@example.test', validatedCode: '0'.repeat(64) })).status,
      401,
      'Authenticate before revealing invoice ownership',
    );
    const conflict = await post({
      ...body,
      email: 'other@example.test',
      validatedCode: signInvoice(invoiceNumber, 'other@example.test', secret),
    });
    assert.equal(conflict.status, 409);
    const invalid = await post({ ...body, phone: '+12025550123' });
    assert.equal(invalid.status, 422);
    assert.ok(invalid.data.fields.includes('phone'));
    assert.equal((await post({ email })).status, 400);
    const malformed = await fetch(`${base}/api/integrations/upmind/vouchers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid',
    });
    assert.equal(malformed.status, 400);
    const requestId = randomUUID(),
      pendingNumber = `PENDING-${randomUUID()}`;
    await db.execute(
      'INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,reason) VALUES (?,?,?,?,?,?,?)',
      [requestId, pendingNumber, email, email, '01700000000', 'Pending Test', 'manual_review'],
    );
    const pending = {
      ...body,
      invoiceNumber: pendingNumber,
      validatedCode: signInvoice(pendingNumber, email, secret),
    };
    assert.equal((await post(pending)).status, 202);
    assert.equal((await post(pending)).status, 202);
    assert.equal(
      (await rows(db, 'SELECT id FROM invoice_requests WHERE invoice_number=?', [pendingNumber])).length,
      1,
    );
    const actor = randomUUID(),
      token = randomUUID(),
      csrf = randomUUID();
    await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      actor,
      `${actor}@example.test`,
      'Contract Admin',
    ]);
    await db.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(token), actor, csrf],
    );
    const decision = await fetch(`${base}/api/admin/requests/${requestId}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `campaign_test_session=${token}`,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ decision: 'approve', reason: 'Fictional approval test' }),
    });
    assert.equal(decision.status, 200);
    assert.equal((await post(pending)).data.status, 'already_issued');
    const rejectedId = randomUUID(),
      rejectedNumber = `REJECTED-${randomUUID()}`;
    await db.execute(
      "INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,state,reason) VALUES (?,?,?,?,?,?,'rejected',?)",
      [rejectedId, rejectedNumber, email, email, '01700000000', 'Rejected Test', 'support_decision'],
    );
    assert.equal(
      (
        await post({
          ...body,
          invoiceNumber: rejectedNumber,
          validatedCode: signInvoice(rejectedNumber, email, secret),
        })
      ).data.status,
      'rejected',
    );
    assert.equal(
      (
        await rows(
          db,
          "SELECT id FROM delivery_outbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))='ready_voucher'",
          [email],
        )
      ).length,
      0,
      'v1 must not add an app-owned ready email',
    );
    process.env.TEST_VOUCHER_EMAIL_OWNER = 'app';
    const ready = () =>
      rows(
        db,
        "SELECT payload FROM delivery_outbox WHERE kind='email' AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))='ready_voucher'",
        [email],
      );
    const number = `MAIL-${randomUUID()}`;
    const paid = { ...body, invoiceNumber: number, validatedCode: signInvoice(number, email, secret) };
    const result = await post(paid);
    assert.equal(result.status, 201);
    assert.equal((await post(paid)).data.status, 'already_issued');
    const [voucher] = await rows(
      db,
      'SELECT v.id,v.code FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id WHERE r.invoice_number=?',
      [number],
    );
    assert.ok(!JSON.stringify(result.data).includes(voucher.code));
    const mail = await ready();
    assert.equal(mail.length, 1);
    const { message, url } = mail[0].payload;
    assert.equal(url, result.data.loginUrl);
    for (const part of [
      url,
      email,
      voucher.code,
      result.data.voucher.offer,
      'Bangladesh time',
      'one-time login code',
    ])
      assert.ok(message.includes(part), part);
    await runTestWorker(db);
    assert.equal(
      (
        await rows(db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
          `voucher-ready:${voucher.id}`,
        ])
      )[0].payload.message,
      message,
    );
    delete process.env.TEST_SIGNING_SECRET;
    assert.equal((await post(body)).status, 503);
    process.env.TEST_SIGNING_SECRET = secret;
    await db.execute('UPDATE rate_limits SET hits=60 WHERE bucket=?', [hash(`integration:${ip}`)]);
    const limited = await post({ ...body, validatedCode: '0'.repeat(64) });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.retry) > 0);
  } finally {
    if (previousOwner === undefined) delete process.env.TEST_VOUCHER_EMAIL_OWNER;
    else process.env.TEST_VOUCHER_EMAIL_OWNER = previousOwner;
    process.env.TEST_SIGNING_SECRET = secret;
    await new Promise<void>((r) => server.close(() => r()));
    await db.end();
  }
});
test('Local callback timeout after storage retries the same reference without duplicate receiver effects', async () => {
  const db = openDatabase();
  try {
    const invoiceNumber = `TIMEOUT-${randomUUID()}`,
      email = `${randomUUID()}@example.test`,
      reference = randomUUID(),
      key = `timeout:${reference}`;
    await db.execute(
      'INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name) VALUES (?,?,?,?,?,?)',
      [randomUUID(), invoiceNumber, email, email, '01700000000', 'Timeout Test'],
    );
    await enqueue(db, key, 'upmind', {
      event: 'voucher.redeemed',
      invoiceNumber,
      validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
      redemption: { reference, billAmount: '400.00', discountAmount: '400.00', customerPaid: '0.00' },
      testTimeoutAfterStore: true,
    });
    const now = new Date(Date.now() + 1000);
    await runTestWorker(db, now);
    assert.equal(
      (await rows(db, 'SELECT reference FROM fake_upmind_events WHERE reference=?', [reference])).length,
      1,
    );
    assert.equal(
      (await rows(db, 'SELECT state FROM delivery_outbox WHERE delivery_key=?', [key]))[0].state,
      'pending',
    );
    await runTestWorker(db, new Date(now.getTime() + 60000));
    assert.equal(
      (await rows(db, 'SELECT reference FROM fake_upmind_events WHERE reference=?', [reference])).length,
      1,
    );
    const [job] = await rows(db, 'SELECT state,attempts FROM delivery_outbox WHERE delivery_key=?', [key]);
    assert.equal(job.state, 'delivered');
    assert.equal(job.attempts, 2);
  } finally {
    await db.end();
  }
});

test('Interrupted lease, eight attempts, restricted concurrent resend and durable history', async () => {
  const { claimDelivery, retryDelays } = await import('../server/deliveries.js');
  const db = openDatabase(),
    server = createApp(db).listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/deliveries`;
  const id = randomUUID(),
    reference = randomUUID(),
    csrf = randomUUID();
  const payload = {
    event: 'voucher.redeemed',
    invoiceNumber: id,
    validatedCode: '0'.repeat(64),
    redemption: { reference },
  };
  async function session(role: string) {
    const user = randomUUID(),
      token = randomUUID();
    await db.execute('INSERT INTO users (id,email,name,role) VALUES (?,?,?,?)', [
      user,
      `${user}@example.test`,
      'Delivery Test',
      role,
    ]);
    await db.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(token), user, csrf],
    );
    return {
      Cookie: `campaign_test_session=${token}`,
      'X-CSRF-Token': csrf,
      'Content-Type': 'application/json',
    };
  }
  try {
    let now = new Date('2020-01-01T00:00:00Z');
    await db.execute(
      "INSERT INTO delivery_outbox(id,delivery_key,kind,payload,next_run) VALUES (?,?,'upmind',?,?)",
      [id, `test:${id}`, JSON.stringify(payload), now],
    );
    const claims = await Promise.all([claimDelivery(db, now), claimDelivery(db, now)]);
    assert.deepEqual(
      claims.filter(Boolean).map((c) => c?.id),
      [id],
    );
    assert.equal(await runTestWorker(db, new Date(+now + 29999)), 0);
    now = new Date(+now + 30000);
    await runTestWorker(db, now);
    for (const delay of retryDelays) {
      now = new Date(+now + delay * 1000);
      assert.equal(await runTestWorker(db, new Date(+now - 1)), 0);
      assert.equal(await runTestWorker(db, now), 1);
    }
    const admin = await session('admin'),
      other = await session('customer');
    const resend = (headers: Record<string, string>, reason = 'Verified Test callback') =>
      fetch(`${base}/${id}/resend`, { method: 'POST', headers, body: JSON.stringify({ reason }) });
    assert.equal((await resend(other)).status, 403);
    assert.equal((await resend({ ...admin, 'X-CSRF-Token': 'wrong' })).status, 403);
    assert.equal((await resend(admin, '  ')).ok, false);
    const failed = await (await fetch(`${base}?state=failed`, { headers: admin })).json();
    assert.ok(
      failed.jobs.some((job: { id: string; attempts: number }) => job.id === id && job.attempts === 8),
    );
    assert.ok(!JSON.stringify(failed).includes('validatedCode'));
    const results = await Promise.all([resend(admin), resend(await session('admin'))]);
    assert.deepEqual(results.map((r) => r.status).sort(), [202, 409]);
    const [job] = await rows(db, 'SELECT state,payload,attempts FROM delivery_outbox WHERE id=?', [id]);
    assert.deepEqual(job.payload, payload);
    assert.equal(job.state, 'pending');
    assert.equal(job.attempts, 0);
    assert.equal(
      (await rows(db, "SELECT id FROM audit_events WHERE entity_id=? AND action='delivery.resend'", [id]))
        .length,
      1,
    );
    const history = await (await fetch(`${base}/${id}/attempts`, { headers: admin })).json();
    assert.equal(history.length, 8);
    assert.equal(history[7].outcome, 'expired');
    assert.equal(history[0].http_status, 401);
    assert.equal(history[0].outcome, 'failed');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await db.end();
  }
});

test('Upmind Test HTTP envelope and 500 to 200 after exactly one minute', async () => {
  const { callbackRequest, receiveCallback } = await import('../server/callback.js');
  const db = openDatabase();
  try {
    const reference = randomUUID(),
      invoiceNumber = `RETRY-${randomUUID()}`,
      email = `${randomUUID()}@example.test`;
    await db.execute(
      'INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name) VALUES (?,?,?,?,?,?)',
      [randomUUID(), invoiceNumber, email, email, '01700000000', 'Retry Test'],
    );
    const payload = {
      event: 'voucher.redeemed',
      invoiceNumber,
      validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
      voucher: { offer: 'Coffee' },
      redemption: {
        reference,
        redeemedAt: new Date().toISOString(),
        branch: 'Demo',
        cafe: 'Test',
        branchCode: 'D1',
        currency: 'BDT',
        billAmount: '400.00',
        discountAmount: '400.00',
        customerPaid: '0.00',
      },
    };
    const job = { ...payload, testFailures: 1 },
      request = callbackRequest(job);
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers.get('user-agent'), 'HostingCoffeeCampaign/1.0');
    assert.equal(request.headers.get('content-type'), 'application/json');
    assert.deepEqual(await request.json(), payload);
    assert.equal(await receiveCallback(db, callbackRequest({ ...job, event: 'unknown' })), 204);
    const key = `retry-callback:${reference}`;
    await enqueue(db, key, 'upmind', job);
    const now = Date.now() + 1000;
    await runTestWorker(db, new Date(now));
    await runTestWorker(db, new Date(now + 59999));
    assert.equal(
      (await rows(db, 'SELECT reference FROM fake_upmind_events WHERE reference=?', [reference])).length,
      0,
    );
    await runTestWorker(db, new Date(now + 60000));
    const attempts = await rows(
      db,
      'SELECT a.http_status FROM delivery_attempts a JOIN delivery_outbox d ON d.id=a.job_id WHERE d.delivery_key=? ORDER BY a.attempt_no',
      [key],
    );
    assert.deepEqual(
      attempts.map((a) => a.http_status),
      [500, 200],
    );
    const [stored] = await rows(db, 'SELECT payload FROM fake_upmind_events WHERE reference=?', [reference]);
    assert.deepEqual(stored.payload, payload);
  } finally {
    await db.end();
  }
});
