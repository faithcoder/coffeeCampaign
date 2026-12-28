import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, settle, eligible } from '../server/domain/money.js';
import { verifyInvoice, signInvoice } from '../server/domain/signature.js';
import { readConfig } from '../server/config.js';
import { controlledClock } from '../server/testing/clock.js';
import { fixtures } from '../server/testing/fixtures.js';
import { fakeUpmind, localInbox } from '../server/testing/fakes.js';
for (const [bill, payable, due, forfeited] of [
  [40000, 40000, 0, 10000],
  [50000, 50000, 0, 0],
  [70000, 50000, 20000, 0],
  [90000, 50000, 40000, 0],
])
  test(`Single-use settlement for ${bill / 100} taka`, () =>
    assert.deepEqual(settle(bill, 50000), {
      bill,
      faceConsumed: 50000,
      partnerPayable: payable,
      customerPays: due,
      forfeited,
    }));
test('Receipt example liability reconciles independently of face value', () => {
  const rows = [40000, 50000, 90000].map((bill) => settle(bill, 50000));
  assert.equal(
    rows.reduce((n, r) => n + r.partnerPayable, 0),
    140000,
  );
  assert.equal(
    rows.reduce((n, r) => n + r.customerPays, 0),
    40000,
  );
});
test('Decimal parsing rejects zero, negatives, scientific notation and excess precision', () => {
  for (const s of ['0', '-1', '1.001', '1e2', 'NaN', ' 1', '01', '9999999999'])
    assert.throws(() => parseMoney(s));
  assert.equal(parseMoney('1800.01'), 180001);
  assert.equal(parseMoney('0.01'), 1);
});
test('Eligibility requires fully paid amount strictly above USD 15', () => {
  assert.equal(eligible(1500n, 'USD', true), false);
  assert.equal(eligible(1501n, 'USD', true), true);
  assert.equal(eligible(1501n, 'USD', false), false);
  const fx = { numerator: 120n, denominator: 1n };
  assert.equal(eligible(180000n, 'BDT', true, fx), false);
  assert.equal(eligible(180001n, 'BDT', true, fx), true);
  assert.equal(eligible(180001n, 'BDT', true), false);
});
test('Signature preserves original invoice and email case; malformed digest rejected', () => {
  const secret = 'a'.repeat(64);
  const digest = signInvoice('INV-001', 'Person@example.test', secret);
  assert.ok(verifyInvoice('INV-001', 'Person@example.test', digest, secret));
  assert.equal(verifyInvoice('INV-001', 'person@example.test', digest, secret), false);
  for (const bad of ['xyz', digest.toUpperCase(), digest.slice(2)])
    assert.equal(verifyInvoice('INV-001', 'Person@example.test', bad, secret), false);
});
test('Live and shared storage configuration fail closed', () => {
  assert.throws(() => readConfig({ APP_MODE: 'live' }));
  assert.throws(() => readConfig({ TEST_STORAGE_ROOT: 'web/uploads' }));
  assert.throws(() =>
    readConfig({ TEST_STORAGE_ROOT: 'private/shared', LIVE_STORAGE_ROOT: 'private/shared' }),
  );
  assert.throws(() => readConfig({ TEST_DATABASE_URL: 'same', LIVE_DATABASE_URL: 'same' }));
  assert.equal(readConfig({}).mode, 'test');
});
test('Fictional fixtures use a controllable clock and include two vouchers', () => {
  const clock = controlledClock('2026-12-15T00:00:00Z');
  const data = fixtures(clock);
  assert.equal(data.filter((r) => r.kind === 'voucher').length, 2);
  assert.equal(data.filter((r) => r.kind === 'outlet').length, 4);
  clock.advance(1000);
  assert.equal(clock.now().toISOString(), '2026-12-15T00:00:01.000Z');
});
test('In-process delivery doubles deduplicate without network calls', () => {
  const fake = fakeUpmind('b'.repeat(64));
  const request = fake.request('INV-001', 'person@example.test');
  const event = { ...request, event: 'voucher.redeemed', redemption: { reference: 'reference-1' } };
  assert.equal(fake.receive(event, 'other@example.test'), 401);
  assert.equal(fake.receive(event, request.email), 200);
  assert.equal(fake.receive(event, request.email), 200);
  assert.equal(fake.count(), 1);
  const inbox = localInbox();
  inbox.send('key', 'customer@example.test', 'preview');
  inbox.send('key', 'customer@example.test', 'preview');
  assert.equal(inbox.list().length, 1);
});

test('Percentage offers round down to poisha and never exceed the cap', () => {
  assert.deepEqual(settle(40005, 50000, 1250), {
    bill: 40005,
    faceConsumed: 50000,
    partnerPayable: 5000,
    customerPays: 35005,
    forfeited: 45000,
  });
  assert.equal(settle(999999, 50000, 1250).partnerPayable, 50000);
  assert.throws(() => settle(40000, 50000, 10001));
});
