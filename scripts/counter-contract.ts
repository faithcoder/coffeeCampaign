import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { verifyPin } from '../server/security.js';
import { rows } from '../server/sql.js';
import { actor, db, expectHttp, intake, reviewPort, second, send, signed } from './laravel-fixtures.js';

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

  const payload = signed(customer.email);
  await expectHttp(201, intake, undefined, payload);
  const [voucher] = await rows(
    db,
    'SELECT v.id FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id WHERE i.invoice_number=?',
    [payload.invoiceNumber],
  );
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
  const [queue] = await (await expectHttp(200, '/partner/pending', cashier)).json();
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0].pos_code, intent.pos_code);
  assert.equal(queue.items[0].id, intent.id);
  const path = `/intents/${intent.id}/confirm`;
  await expectHttp(404, `/intents/${intent.id}`, outsider);
  await expectHttp(403, path, outsider, { idempotencyKey: randomUUID() });
  await expectHttp(403, path, customer, { idempotencyKey: randomUUID(), pin: ' ' + pin });
  const approvals = [{ idempotencyKey: randomUUID(), pin }, { idempotencyKey: randomUUID() }];
  const replies = await Promise.all([
    send(path, customer, approvals[0]),
    send(path, cashier, approvals[1], second),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const winner = replies.findIndex((r) => r.ok);
  const result = await replies[winner].json();
  assert.equal(result.pos_code, intent.pos_code);
  assert.deepEqual(
    await (await expectHttp(200, path, [customer, cashier][winner], approvals[winner])).json(),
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
  await expectHttp(200, '/admin/partner-memberships/remove', admin, membership);
  await expectHttp(401, '/partner/pending', cashier);
  await expectHttp(200, `${directory}/directory`, admin, { action: 'remove' });
} finally {
  await db.end();
}
