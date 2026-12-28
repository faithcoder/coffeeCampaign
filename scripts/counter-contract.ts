import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { verifyPin } from '../server/security.js';
import { rows } from '../server/sql.js';
import { actor, db, expectHttp, first, reviewPort, second, send, signed } from './laravel-fixtures.js';

try {
  const admin = await actor('admin', true);
  const cashier = await actor('partner');
  const outsider = await actor('partner');
  const customer = await actor('customer');
  const disabled = await send('/partner/pending', cashier, undefined, reviewPort);
  assert.equal(disabled.status, 503);
  assert.equal((await disabled.json()).error, 'not_configured');
  await expectHttp(403, '/admin/partners', { ...admin, csrf: randomUUID() }, { name: 'Invalid session' });
  const name = 'Zonal Test';
  const pin = '246810';
  const partner = await (
    await expectHttp(201, '/admin/partners', admin, {
      name,
      branch: { name: 'Zonal East', address: 'Fictional Dhaka', pin, publish: 'no' },
    })
  ).json();
  const directory = `/admin/partners/${partner.id}`;
  const outletId = (await (await expectHttp(200, directory, admin)).json()).branches[0].id;
  const [branch] = await rows(db, 'SELECT pin_hash FROM outlets WHERE id=?', [outletId]);
  assert(verifyPin(pin, branch.pin_hash));
  await db.execute('INSERT INTO memberships(user_id,outlet_id) VALUES (?,?)', [cashier.id, outletId]);
  await db.execute(
    'INSERT INTO memberships(user_id,outlet_id) SELECT ?,id FROM outlets WHERE id<>? LIMIT 1',
    [outsider.id, outletId],
  );
  await expectHttp(404, `/managed-outlets/${outletId}/standee`, outsider);
  const rename = { action: 'rename', previous: name, name: 'Zonal Coffee' };
  const business = `/business/${partner.id}`;
  await expectHttp(403, business, cashier, rename);
  const membership = { userId: cashier.id, outletId, reason: 'Testing branch isolation' };
  await expectHttp(200, '/admin/partner-memberships/manager', admin, { ...membership, enabled: true });
  await expectHttp(200, business, cashier, rename);
  await expectHttp(409, business, cashier, rename);
  await db.execute('UPDATE outlets SET phone=?,phone_verified=1 WHERE id=?', ['+8801700000001', outletId]);

  const phonePath = '/admin/partner-memberships/phone';
  const phoneLink = { userId: cashier.id, outletId, phone: '+8801700000001', link: true, confirmed: true };
  await expectHttp(403, phonePath, outsider, phoneLink);
  await expectHttp(409, phonePath, admin, { ...phoneLink, phone: '+8801700000002' });
  await expectHttp(200, phonePath, admin, phoneLink);
  const members = await (await expectHttp(200, '/admin/partner-memberships', admin)).json();
  assert.equal(
    members.find((member: { user_id: string }) => member.user_id === cashier.id).login_phones,
    phoneLink.phone,
  );
  for (const contact of [cashier.email, phoneLink.phone]) {
    const { challengeId } = await (
      await expectHttp(200, '/auth/request', undefined, { contact, portal: 'partner' })
    ).json();
    const [otp] = await rows(db, 'SELECT kind,payload FROM delivery_outbox WHERE delivery_key=?', [
      `otp:${challengeId}`,
    ]);
    assert.equal(otp.kind, contact === cashier.email ? 'email' : 'sms');
    assert.equal(otp.payload.to, contact);
    await expectHttp(200, '/auth/verify', undefined, { challengeId, code: otp.payload.code });
  }
  await expectHttp(200, phonePath, admin, { ...phoneLink, link: false });
  await db.execute('DELETE FROM rate_limits WHERE bucket=SHA2(?,256)', [`otp:contact:${phoneLink.phone}`]);
  const branchEmail = `${randomUUID()}@example.test`;
  const brandEmail = `${randomUUID()}@example.test`;
  await db.execute('UPDATE outlets SET admin_email=?,admin_phone=? WHERE id=?', [
    branchEmail,
    '01700 000002',
    outletId,
  ]);
  await db.execute('UPDATE partners SET admin_email=?,admin_phone=? WHERE id=?', [
    brandEmail,
    '+8801700000003',
    partner.id,
  ]);
  const sibling = await (
    await expectHttp(201, '/admin/partner-outlets', admin, {
      partnerId: partner.id,
      name: 'Zonal West',
      address: 'Fictional Dhaka',
      publish: 'no',
    })
  ).json();
  await db.execute('UPDATE outlets SET phone=?,phone_verified=1 WHERE id=?', ['+8801700000045', sibling.id]);
  let branchSession: typeof cashier | undefined;
  for (const contact of [branchEmail, brandEmail, '+8801700000002', '+8801700000003', phoneLink.phone]) {
    const { challengeId } = await (
      await expectHttp(200, '/auth/request', undefined, { contact, portal: 'partner' })
    ).json();
    const [otp] = await rows(db, 'SELECT kind,payload FROM delivery_outbox WHERE delivery_key=?', [
      `otp:${challengeId}`,
    ]);
    assert.equal(otp.payload.to, contact);
    assert.equal(otp.kind, contact.includes('@') ? 'email' : 'sms');
    const body = { challengeId, code: otp.payload.code };
    const login = await expectHttp(200, '/auth/verify', undefined, body);
    const token = login.headers.get('set-cookie')!.split(';')[0].split('=')[1];
    const session = { ...cashier, token, csrf: (await login.json()).csrf };
    assert.equal((await (await expectHttp(200, '/me', session)).json()).user.directoryOnly, true);
    const pending = await (await expectHttp(200, '/partner/pending', session)).json();
    assert.deepEqual(
      pending.map((item: { id: string }) => item.id),
      contact === brandEmail || contact === '+8801700000003' ? [outletId, sibling.id] : [outletId],
    );
    if (contact === branchEmail) branchSession = session;
    await expectHttp(404, `/managed-outlets/${outletId}/standee`, session);
    if (contact === phoneLink.phone) {
      await expectHttp(401, '/auth/verify', undefined, body);
      await db.execute('UPDATE outlets SET phone_verified=0 WHERE id=?', [outletId]);
      await expectHttp(401, '/partner/pending', session);
      await db.execute('UPDATE outlets SET phone_verified=1 WHERE id=?', [outletId]);
    }
  }
  assert(branchSession);
  const stale = await (
    await expectHttp(200, '/auth/request', undefined, { portal: 'partner', contact: '+8801700000045' })
  ).json();
  const [oldOtp] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `otp:${stale.challengeId}`,
  ]);
  await db.execute('UPDATE outlets SET phone_verified=0 WHERE id=?', [sibling.id]);
  await expectHttp(401, '/auth/verify', undefined, {
    challengeId: stale.challengeId,
    code: oldOtp.payload.code,
  });
  const payload = {
    ...signed(customer.email),
    customerId: '000123',
    amountMinor: 1501,
    currency: 'USD',
    paymentStatus: 'paid',
    paidAt: `${new Date().toISOString().slice(0, 19)}Z`,
  };
  const call = (value: object, stamp = Math.floor(Date.now() / 1000), tamper = false, port = first) => {
    const path = '/api/integrations/upmind/v2/vouchers';
    const method = 'POST',
      body = JSON.stringify(value);
    const signature = createHmac('sha256', process.env.UPMIND_SIGNING_SECRET!)
      .update([stamp, method, path, body].join('\n'))
      .digest('hex');
    return fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Upmind-Timestamp': String(stamp),
        'X-Upmind-Signature': signature,
      },
      body: tamper ? `${body.replace('1501', '1502')} ` : body,
    });
  };
  assert.equal((await fetch(`http://127.0.0.1:${first}/api/integrations/upmind/v2/rule`)).status, 404);
  const sync = { purpose: 'customer_sync', email: customer.email, customerId: 'C-0912' };
  assert.equal((await call(sync, undefined, true)).status, 401);
  assert.equal((await call(sync, 1234567890)).status, 401);
  assert.equal((await call({ ...sync, purpose: 'unknown' })).status, 422);
  const syncResult = await call(sync);
  assert.equal(syncResult.status, 202);
  assert.deepEqual(await syncResult.json(), { status: 'received' });
  const syncNumbers = [randomUUID(), randomUUID()];
  for (const invoiceNumber of syncNumbers) {
    const record = { ...sync, invoiceNumber, phone: '01700-000000' };
    assert.equal((await call(record)).status, 202);
    assert.equal((await call(record)).status, 202);
    assert.equal((await call({ ...record, email: admin.email })).status, 409);
  }
  const synced = await rows(
    db,
    "SELECT * FROM invoice_requests WHERE upmind_customer_id='C-0912' ORDER BY id",
  );
  assert.equal(synced.length, 2);
  assert(
    synced.every(
      (r) => r.reason === 'customer_sync' && r.state === 'pending_review' && r.paid_usd_cents === null,
    ),
  );
  const ids = synced.map((r) => r.id);
  const batch = '/admin/requests/approve',
    approval = { ids, confirmed: true };
  await expectHttp(403, `/admin/requests/${ids[0]}/decision`, await actor('admin'), { decision: 'approve' });
  await expectHttp(403, batch, cashier, approval);
  await expectHttp(422, batch, admin, { ...approval, ids: [ids[0], ids[0]] });
  await expectHttp(422, batch, admin, { ...approval, confirmed: false });
  await expectHttp(409, batch, admin, { ...approval, ids: [ids[0], 'ffffffff-ffff-4fff-8fff-ffffffffffff'] });
  assert.equal((await rows(db, 'SELECT * FROM vouchers WHERE request_id=?', [ids[0]])).length, 0);
  await expectHttp(200, batch, admin, approval);
  await expectHttp(409, batch, admin, approval);
  assert.equal((await rows(db, 'SELECT * FROM vouchers WHERE request_id IN (?,?)', ids)).length, 2);
  assert.equal(
    (await rows(db, "SELECT * FROM audit_events WHERE action='request.approve' AND entity_id IN (?,?)", ids))
      .length,
    2,
  );
  async function notifications(id: string) {
    return rows(
      db,
      `SELECT d.kind, d.payload, v.code FROM vouchers v JOIN delivery_outbox d
      ON d.delivery_key IN (CONCAT('voucher-ready:',v.id),CONCAT('manual-voucher:',v.id))
      WHERE v.request_id=? ORDER BY d.kind`,
      [id],
    );
  }
  for (const id of ids) {
    const jobs = await notifications(id);
    assert.deepEqual(jobs.map((j) => j.kind).sort(), ['email', 'sms']);
    for (const job of jobs) {
      assert.equal(job.payload.to, job.kind === 'sms' ? '+8801700000000' : customer.email);
      assert(job.payload.message.includes(job.code));
    }
  }
  for (const decision of ['approve', 'reject']) {
    const invoiceNumber = randomUUID();
    assert.equal((await call({ ...sync, invoiceNumber, phone: '+8801700000000' })).status, 202);
    const [entry] = await rows(db, 'SELECT id FROM invoice_requests WHERE invoice_number=?', [invoiceNumber]);
    await expectHttp(200, `/admin/requests/${entry.id}/decision`, admin, { decision });
    const [result] = await rows(db, 'SELECT state FROM invoice_requests WHERE id=?', [entry.id]);
    assert.equal(result.state, decision === 'approve' ? 'issued' : 'rejected');
    assert.equal((await notifications(entry.id)).length, decision === 'approve' ? 2 : 0);
  }
  const missing = randomUUID();
  assert.equal((await call({ ...sync, invoiceNumber: missing })).status, 202);
  const [noPhone] = await rows(db, 'SELECT id FROM invoice_requests WHERE invoice_number=?', [missing]);
  const skipped = await expectHttp(200, `/admin/requests/${noPhone.id}/decision`, admin, {
    decision: 'approve',
  });
  assert.equal((await skipped.json()).smsQueued, false);
  assert.deepEqual(
    (await notifications(noPhone.id)).map((j) => j.kind),
    ['email'],
  );
  const verified = await actor('customer');
  const verifiedPhone = '+8801899887701';
  await db.execute(
    "INSERT INTO contacts(id,user_id,kind,value,verified_at) VALUES (?,?,'phone',?,UTC_TIMESTAMP())",
    [randomUUID(), verified.id, verifiedPhone],
  );
  for (const [recipient, number] of [
    [customer.email, verifiedPhone],
    [verified.email, '01700000000'],
  ]) {
    const invoiceNumber = randomUUID();
    assert.equal(
      (await call({ purpose: 'customer_sync', email: recipient, invoiceNumber, phone: number })).status,
      202,
    );
    const [record] = await rows(db, 'SELECT id FROM invoice_requests WHERE invoice_number=?', [
      invoiceNumber,
    ]);
    await expectHttp(200, `/admin/requests/${record.id}/decision`, admin, { decision: 'approve' });
    const sms = (await notifications(record.id)).filter((j) => j.kind === 'sms');
    assert.deepEqual(
      sms.map((j) => j.payload.to),
      recipient === verified.email ? [verifiedPhone] : [],
    );
  }
  // Recreate two pre-upgrade inbox-only records in the isolated drill.
  for (const invoiceNumber of ['SYNC-REVIEW-101', 'SYNC-REVIEW-102']) {
    assert.equal(
      (await call({ ...sync, invoiceNumber, customerName: 'Review Customer', phone: '+8801700000000' }))
        .status,
      202,
    );
    await db.execute("DELETE FROM invoice_requests WHERE invoice_number=? AND reason='customer_sync'", [
      invoiceNumber,
    ]);
  }
  const upgrade = { ...payload, ...signed(customer.email), customerId: 'sync-upgrade', amountMinor: 1 };
  assert.equal(
    (await call({ ...sync, invoiceNumber: upgrade.invoiceNumber, customerId: upgrade.customerId })).status,
    202,
  );
  assert.equal((await (await call(upgrade)).json()).status, 'rejected');
  await db.execute('UPDATE campaigns SET minimum_usd_cents=999 WHERE auto_slot=1');
  assert.equal((await call({ ...payload, ...signed(customer.email), amountMinor: 1000 })).status, 201);
  await db.execute('UPDATE campaigns SET minimum_usd_cents=2500 WHERE auto_slot=1');
  assert.equal(
    (await (await call({ ...payload, ...signed(customer.email), amountMinor: 2000 })).json()).status,
    'rejected',
  );
  await db.execute('UPDATE campaigns SET minimum_usd_cents=1500 WHERE auto_slot=1');
  assert.equal((await call(payload, 1234567890)).status, 401);
  assert.equal((await call(payload, undefined, true)).status, 401);
  assert.equal((await call({ ...payload, validatedCode: '0'.repeat(64) })).status, 401);
  assert.equal((await call({ ...payload, paymentStatus: 'unpaid' })).status, 422);
  assert.equal((await call({ ...payload, currency: 'BDT' })).status, 422);
  const equal = { ...payload, ...signed(customer.email), amountMinor: 1500 };
  assert.equal((await (await call(equal)).json()).status, 'rejected');
  const issued = await Promise.all([call(payload), call(payload, undefined, false, second)]);
  assert.deepEqual(issued.map((r) => r.status).sort(), [200, 201]);
  assert.equal((await call({ ...payload, customerId: '000124' })).status, 409);
  const list = await (await expectHttp(200, '/admin/list/requests?page=1&q=000123', admin)).json();
  assert(
    list.items.some(
      (r: { invoice_number: string; upmind_customer_id: string }) =>
        r.invoice_number === payload.invoiceNumber && r.upmind_customer_id === '000123',
    ),
  );
  const { challengeId } = await (
    await expectHttp(200, '/auth/request', undefined, { email: customer.email })
  ).json();
  const [otp] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `otp:${challengeId}`,
  ]);
  const login = await expectHttp(200, '/auth/verify', undefined, { challengeId, code: otp.payload.code });
  customer.token = login.headers.get('set-cookie')!.split(';')[0].split('=')[1];
  customer.csrf = (await login.json()).csrf;
  const [voucher] = await rows(
    db,
    'SELECT v.id FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id WHERE i.invoice_number=?',
    [payload.invoiceNumber],
  );
  await expectHttp(200, '/admin/templates/ready_voucher', admin, {
    revision: 0,
    subject: 'Voucher for your visit',
    body: 'Welcome {email}! {offer} {code} {expiry} {invoice} {url}',
  });
  await expectHttp(200, '/admin/templates/manual_voucher', admin, {
    revision: 0,
    body: 'Redeem {code} by {expiry}. {invoice} {url}',
  });
  const resend = `/admin/vouchers/${voucher.id}/resend`;
  const resendData = { channel: 'email', reason: 'Customer requested', requestId: randomUUID() };
  await expectHttp(403, resend, customer, resendData);
  await expectHttp(200, resend, admin, resendData);
  await expectHttp(200, resend, admin, resendData);
  await expectHttp(200, resend, admin, { ...resendData, channel: 'sms', requestId: randomUUID() });
  assert.equal(
    (
      await rows(db, 'SELECT id FROM delivery_outbox WHERE delivery_key LIKE ?', [
        `reissue:%:${voucher.id}:%`,
      ])
    ).length,
    2,
  );
  assert.equal(
    (await rows(db, 'SELECT id FROM delivery_outbox WHERE delivery_key=?', [`voucher-ready:${voucher.id}`]))
      .length,
    1,
  );
  const sent = await rows(db, 'SELECT kind,payload FROM delivery_outbox WHERE delivery_key LIKE ?', [
    `reissue:%:${voucher.id}:%`,
  ]);
  const mail = sent.find((r) => r.kind === 'email')!.payload;
  assert.equal(mail.subject, 'Voucher for your visit');
  assert(mail.message.includes(customer.email));
  assert.match(sent.find((r) => r.kind === 'sms')!.payload.message, /^Redeem HC-[0-9]{4} by/);
  const request = { voucherId: voucher.id, outletId, bill: '400', acknowledged: true };
  await expectHttp(409, '/intents', customer, request);
  await expectHttp(200, `/admin/partner-outlets/${outletId}/publish`, admin, {});
  await expectHttp(422, '/intents', customer, { ...request, acknowledged: false });
  await expectHttp(409, '/intents', await actor('customer'), request);
  const old = await (await expectHttp(201, '/intents', customer, request)).json();
  const intent = await (await expectHttp(201, '/intents', customer, request)).json();
  await expectHttp(409, `/intents/${old.id}/confirm`, cashier, { idempotencyKey: randomUUID() });
  const [sms] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `intent:${intent.id}`,
  ]);
  const message = typeof sms.payload === 'string' ? JSON.parse(sms.payload).message : sms.payload.message;
  for (const field of ['Demo User', '01700000000 (unverified)', intent.pos_code])
    assert(message.includes(field), field);
  const [branchQueue] = await (await expectHttp(200, '/partner/pending', branchSession)).json();
  assert.equal(branchQueue.items[0].id, intent.id);
  const [queue] = await (await expectHttp(200, '/partner/pending', cashier)).json();
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0].pos_code, intent.pos_code);
  assert.equal(queue.items[0].id, intent.id);
  const path = `/intents/${intent.id}/confirm`;
  await expectHttp(404, `/intents/${intent.id}`, outsider);
  await expectHttp(403, path, outsider, { idempotencyKey: randomUUID() });
  await expectHttp(403, path, customer, { idempotencyKey: randomUUID(), pin: ` ${pin}` });
  const approvals = [{ idempotencyKey: randomUUID(), pin }, { idempotencyKey: randomUUID() }];
  const replies = await Promise.all([
    send(path, customer, approvals[0]),
    send(path, branchSession, approvals[1], second),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const winner = replies.findIndex((r) => r.ok);
  const result = await replies[winner].json();
  assert.equal(result.pos_code, intent.pos_code);
  assert.deepEqual(
    await (await expectHttp(200, path, [customer, branchSession][winner], approvals[winner])).json(),
    result,
  );
  const ledger = await rows(
    db,
    `SELECT bill_poisha,discount_poisha,due_poisha,forfeited_poisha,payable_poisha,receipt_approved
    FROM redemptions r JOIN settlement_entries s ON r.id=s.redemption_id WHERE voucher_id=?`,
    [voucher.id],
  );
  assert.equal(ledger.length, 1);
  assert.deepEqual(Object.values(ledger[0]).map(Number), [40000, 40000, 0, 10000, 40000, 0]);
  const events = await rows(db, 'SELECT id FROM delivery_outbox WHERE delivery_key IN (?,?)', [
    `success:${result.id}`,
    `redemption:${result.id}`,
  ]);
  assert.equal(events.length, 2);
  await expectHttp(409, resend, admin, { ...resendData, requestId: randomUUID() });
  await expectHttp(200, '/admin/partner-memberships/remove', admin, membership);
  await expectHttp(401, '/partner/pending', cashier);
  await expectHttp(200, `${directory}/directory`, admin, { action: 'remove' });
} finally {
  await db.end();
}
