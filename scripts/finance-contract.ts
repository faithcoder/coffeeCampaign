import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import sharp from 'sharp';
import { rows } from '../server/sql.js';
import { actor, db, expectHttp, intake, reviewPort, second, send, signed } from './laravel-fixtures.js';

const reason = 'Isolated ledger rehearsal';
const bytes = await sharp({ create: { width: 200, height: 120, channels: 3, background: 'white' } })
  .withMetadata()
  .png()
  .toBuffer();
const transfer = {
  method: 'Test',
  reference: randomUUID(),
  confirmed: 'yes',
  reason,
  transferDate: new Date(Date.now() + 21600000).toISOString().slice(0, 10),
};
function image(proof = false, fields: Record<string, string> = {}, invalid = false) {
  const form = new FormData();
  if (proof) for (const [key, value] of Object.entries({ ...transfer, ...fields })) form.set(key, value);
  form.set(
    proof ? 'proof' : 'receipt',
    new Blob([invalid ? 'invalid' : new Uint8Array(bytes)], { type: 'image/png' }),
    'test.png',
  );
  return form;
}
async function race(a: Promise<Response>, b: Promise<Response>, success: number) {
  const replies = await Promise.all([a, b]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [success, 409]);
  return replies.find((r) => r.ok)!.json();
}

try {
  const admin = await actor('admin', true),
    other = await actor('admin', true);
  const cashier = await actor('partner'),
    outsider = await actor('partner'),
    customer = await actor('customer');
  assert.equal((await send('/history', customer, undefined, reviewPort)).status, 503);
  const name = 'Zonal Ledger';
  const { id: partnerId } = await (
    await expectHttp(201, '/admin/partners', admin, {
      name,
      branch: { name: 'Zonal Test Branch', address: 'Fictional Dhaka', publish: 'yes' },
    })
  ).json();
  const [branch] = await rows(db, 'SELECT id FROM outlets WHERE partner_id=?', [partnerId]);
  await db.execute('INSERT INTO memberships(user_id,outlet_id) VALUES (?,?)', [cashier.id, branch.id]);
  const redemptionIds: string[] = [];
  const payouts = '/admin/payouts';
  const batch = { partnerId, redemptionIds };
  const approve = { action: 'approve', reason },
    cancel = { action: 'cancel', reason };
  for (const bill of ['400', '500', '900', '700']) {
    const payload = signed(customer.email);
    await expectHttp(201, intake, undefined, payload);
    const [voucher] = await rows(
      db,
      'SELECT v.id FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id WHERE i.invoice_number=?',
      [payload.invoiceNumber],
    );
    const intent = await (
      await expectHttp(201, '/intents', customer, {
        voucherId: voucher.id,
        outletId: branch.id,
        bill,
        acknowledged: true,
      })
    ).json();
    const { id } = await (
      await expectHttp(200, `/intents/${intent.id}/confirm`, cashier, { idempotencyKey: randomUUID() })
    ).json();
    redemptionIds.push(id);
    const path = `/redemptions/${id}/receipts`;
    await expectHttp(409, payouts, admin, batch);
    await expectHttp(404, path, outsider, image());
    await expectHttp(422, path, customer, image(false, {}, true));
    await expectHttp(403, path, { ...customer, csrf: 'bad' }, image());
    let receipt = await race(send(path, customer, image()), send(path, cashier, image(), second), 201);
    await expectHttp(404, `/receipts/${receipt.id}`, outsider);
    const jpeg = await expectHttp(200, `/receipts/${receipt.id}`, cashier);
    const info = await sharp(Buffer.from(await jpeg.arrayBuffer())).metadata();
    assert.equal(info.format, 'jpeg');
    assert.equal(info.exif, undefined);
    const decision = { status: 'approved', reason };
    if (bill === '700') {
      const review = `/admin/receipts/${receipt.id}/review`;
      await expectHttp(200, review, admin, { status: 'rejected', reason });
      await expectHttp(409, path, customer, image());
      await expectHttp(409, review, admin, decision);
      await expectHttp(409, payouts, admin, batch);
      redemptionIds.pop();
      continue;
    }
    if (bill === '400' || bill === '500') {
      const review = `/admin/receipts/${receipt.id}/review`;
      await expectHttp(403, review, cashier, decision);
      await expectHttp(200, review, admin, {
        status: bill === '400' ? 'resubmission_required' : 'disputed',
        reason,
      });
      receipt = await (await expectHttp(201, path, cashier, image())).json();
      await expectHttp(409, review, admin, decision);
      const held = await (await expectHttp(200, '/history', cashier)).json();
      assert.equal(Number(held.totals.held), Number(bill) * 100);
    }
    const review = `/admin/receipts/${receipt.id}/review`;
    await expectHttp(200, `/admin/receipts/${receipt.id}/image`, admin);
    await race(send(review, admin, decision), send(review, other, decision, second), 200);
    await expectHttp(409, path, customer, image());
    assert.equal(
      (await (await expectHttp(200, `/redemptions/${id}/receipt-status`, customer)).json()).status,
      'approved',
    );
  }
  const receipts = await (
    await expectHttp(200, '/admin/list/receipts?page=1&status=approved&q=Zonal', admin)
  ).json();
  assert.equal(receipts.total, 3);
  await expectHttp(403, payouts, cashier, batch);
  await expectHttp(409, payouts, admin, { ...batch, partnerId: randomUUID() });
  const reserved = await race(
    send(payouts, admin, batch),
    send(payouts, other, { ...batch, redemptionIds: [...redemptionIds].reverse() }, second),
    201,
  );
  await expectHttp(409, `${payouts}/${reserved.id}/payment`, admin, image(true));
  await expectHttp(200, `${payouts}/${reserved.id}/action`, admin, approve);
  await expectHttp(200, `${payouts}/${reserved.id}/action`, admin, cancel);
  const eligible = await (await expectHttp(200, '/admin/payout-eligible', admin)).json();
  assert.equal(eligible.filter((r: { partner_id: string }) => r.partner_id === partnerId).length, 3);
  const adjust = `/admin/redemptions/${redemptionIds[0]}/adjustments`;
  const adjustment = { key: randomUUID(), delta: -100, reason };
  await expectHttp(409, adjust, admin, adjustment);
  for (const ids of [redemptionIds.slice(0, 2), redemptionIds.slice(2)]) {
    const { id } = await (await expectHttp(201, payouts, admin, { partnerId, redemptionIds: ids })).json();
    const action = `${payouts}/${id}/action`,
      payment = `${payouts}/${id}/payment`;
    await expectHttp(200, action, admin, approve);
    await expectHttp(422, payment, admin, image(true, { transferDate: '2001-01-01' }));
    await expectHttp(422, payment, admin, image(true, { confirmed: 'no' }));
    if (ids.length === 1) {
      await expectHttp(409, payment, admin, image(true));
      transfer.reference = randomUUID();
    }
    await race(send(payment, admin, image(true)), send(payment, other, image(true), second), 200);
    await expectHttp(409, action, admin, cancel);
    await expectHttp(403, `${payouts}/${id}/proof`, cashier);
    await expectHttp(200, `${payouts}/${id}/proof`, admin);
    const messages = await rows(db, 'SELECT delivery_key FROM delivery_outbox WHERE delivery_key LIKE ?', [
      `statement:${id}:%`,
    ]);
    assert.deepEqual(
      messages.map((r) => r.delivery_key),
      [`statement:${id}:${cashier.id}`],
    );
  }
  await race(send(adjust, admin, adjustment), send(adjust, other, adjustment, second), 201);
  await expectHttp(409, adjust, admin, adjustment);
  await expectHttp(422, adjust, admin, { ...adjustment, key: randomUUID(), delta: -40000 });
  const paid = await (await expectHttp(200, '/admin/list/payouts?page=1&status=paid&q=Zonal', admin)).json();
  assert.equal(paid.total, 2);
  const [report] = await (
    await expectHttp(200, '/admin/reports?partner=Zonal%20Ledger&receipt=approved', admin)
  ).json();
  assert.deepEqual(
    ['payable', 'paid', 'due', 'held', 'adjustment'].map((k) => Number(report[k])),
    [140000, 140000, 40000, 0, -100],
  );
  const statement = await (
    await expectHttp(
      200,
      '/history?payout=paid&receipt=approved&minBill=400.01&sort=bill&direction=asc',
      cashier,
    )
  ).json();
  assert.equal(statement.total, 2);
  assert.equal(statement.items[0].bill_poisha, 50000);
  assert.equal(statement.items[0].customer_email, customer.email);
  assert.equal(statement.items[0].customer_name, 'Campaign Fixture');
  assert.match(statement.items[0].customer_phone.replace(/\D/g, ''), /01700000000$/);
  assert(!('voucher_code' in statement.items[0]));
  for (const term of [customer.email, 'Campaign Fixture', '+880 1700 000000']) {
    const path = `/history?search=${encodeURIComponent(term)}`;
    assert((await (await expectHttp(200, path, cashier)).json()).total > 0);
    assert.equal((await (await expectHttp(200, path, outsider)).json()).total, 0);
  }
  const visit = `/history/${redemptionIds[0]}/receipt-link`;
  await expectHttp(404, visit, outsider);
  assert(!('paid_poisha' in (await (await expectHttp(200, visit, customer)).json())));
  const csv = await (await expectHttp(200, '/history/export?billBand=below500', cashier)).text();
  assert(csv.includes('400.00') && !csv.includes(customer.email));
  await expectHttp(422, '/history?minBill=300&maxBill=299.99', cashier);
  await expectHttp(422, '/history?from=2026-01-02&to=2026-01-01', admin);
  await expectHttp(403, '/admin/reports', cashier);
  const rejected = await (
    await expectHttp(200, '/history?receipt=rejected&payout=unallocated', customer)
  ).json();
  assert.equal(rejected.total, 1);
  const searched = await (
    await expectHttp(200, `/history?search=${rejected.items[0].pos_code}`, admin)
  ).json();
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].customer_email, customer.email);
  const root = process.env.TEST_STORAGE_ROOT!;
  assert.equal((await readdir(`${root}/proofs`)).length, 2);
  assert.equal((await readdir(`${root}/receipts`)).length, 6);
  await expectHttp(200, `/admin/partners/${partnerId}/directory`, admin, { action: 'remove' });
} finally {
  await db.end();
}
