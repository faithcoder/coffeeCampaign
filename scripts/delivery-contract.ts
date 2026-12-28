import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { decrypt, encrypt } from '../server/mfa.js';
import { rows } from '../server/sql.js';
import { actor, db, expectHttp, reviewPort, second, send } from './laravel-fixtures.js';

const settings = '/admin/delivery-settings',
  jobs = '/admin/deliveries';
const artisan = process.env.DRILL_ARTISAN!;
const worker = () => execFileSync('php', [artisan, 'campaign:deliver'], { encoding: 'utf8', timeout: 30000 });
async function job(key: string, payload: object, kind = 'email') {
  const id = randomUUID();
  await db.execute(
    'INSERT INTO delivery_outbox(id,delivery_key,kind,payload,next_run,queued_at) VALUES(?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))',
    [id, key, kind, JSON.stringify(payload)],
  );
  return id;
}
async function due(id: string) {
  await db.execute('UPDATE delivery_outbox SET next_run=UTC_TIMESTAMP(3) WHERE id=?', [id]);
}
async function race(first: Promise<Response>, other: Promise<Response>, success = 200) {
  const replies = await Promise.all([first, other]);
  assert.deepEqual(replies.map((x) => x.status).sort(), [success, 409]);
}
try {
  const admin = await actor('admin', true),
    other = await actor('admin', true),
    cashier = await actor('partner');
  await expectHttp(403, settings, cashier);
  await expectHttp(403, '/admin/inbox?page=1&q=', admin);
  await expectHttp(403, jobs, cashier);
  assert.equal((await send(settings, admin, undefined, reviewPort)).status, 503);
  await expectHttp(422, `${settings}/mode`, admin, { mode: 'live', revision: 0 });
  await expectHttp(403, `${settings}/provider`, admin, { channel: 'sms' });
  const saved = await (await expectHttp(200, settings, admin)).json();
  assert.equal(saved.length, 2);
  for (const config of saved) {
    const { configured, ...data } = config;
    assert(configured && !('secret' in config) && !('encrypted_secret' in config));
    const secret = ` ${randomUUID()} `;
    const result = await (await expectHttp(200, settings, admin, { ...data, secret })).json();
    assert(!JSON.stringify(result).includes(secret.trim()));
    await expectHttp(409, settings, admin, { ...data, secret: '' });
    const current = await (
      await expectHttp(200, settings, admin, { ...data, revision: result.revision, secret: '' })
    ).json();
    const [row] = await rows(
      db,
      'SELECT encrypted_secret,configuration FROM delivery_settings WHERE channel=?',
      [data.channel],
    );
    assert.equal(decrypt(row.encrypted_secret), secret);
    assert(!JSON.stringify(row.configuration).includes(secret.trim()));
    await db.execute('UPDATE delivery_settings SET encrypted_secret=? WHERE channel=?', [
      encrypt(randomUUID()),
      data.channel,
    ]);
    const check = { channel: data.channel, revision: current.revision };
    await expectHttp(200, `${settings}/check`, admin, check);
    const sample = { ...check, sampleId: randomUUID() };
    await expectHttp(200, `${settings}/sample`, admin, sample);
    await expectHttp(200, `${settings}/sample`, admin, sample);
    const events = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
      `preview:${admin.id}:${data.channel}:${sample.sampleId}`,
    ]);
    assert.equal(events.length, 1);
    assert(!events[0].payload.transport);
  }
  await expectHttp(422, settings, other, {
    channel: 'sms',
    revision: 0,
    provider: 'Test',
    sender: 'Sender',
    endpoint: 'https://example.test/gateway?key=bad',
  });
  const templates = '/admin/templates';
  const items = await (await expectHttp(200, templates, admin)).json();
  assert.equal(items.length, 12);
  const email = items.find((t: { name: string; variant?: string }) => t.name === 'ready_voucher');
  assert(email.required.includes('{code}'));
  const version = `${templates}/ready_voucher:Weekend`;
  const copy = { body: email.body, subject: 'Your weekend voucher', revision: 0 };
  await expectHttp(200, version, admin, copy);
  await expectHttp(409, version, admin, copy);
  await expectHttp(422, version, admin, { ...copy, revision: 1, subject: 'line\nBcc: invalid' });
  await expectHttp(422, `${templates}/sms_login`, admin, { body: 'Change {code}', revision: 0 });
  const savedTemplates = await (await expectHttp(200, templates, admin)).json();
  assert.equal(
    savedTemplates.find((t: { name: string; variant?: string }) => t.variant === 'Weekend').subject,
    copy.subject,
  );
  assert.equal(
    savedTemplates.find((t: { name: string; variant?: string }) => t.name === 'ready_voucher').subject,
    email.subject,
  );
  await expectHttp(200, `${templates}/manual_voucher:Short`, admin, {
    body: '{invoice} {code} {expiry} {url}',
    revision: 0,
  });
  const edit = `${templates}/voucher_expiry`;
  await expectHttp(422, `${edit}/preview`, admin, { body: '{url} {url}' });
  const update = { body: 'Expiring soon. {url}', revision: 0 };
  await race(send(edit, admin, update), send(edit, other, update, second));
  const [voucher] = await rows(db, "SELECT id FROM vouchers WHERE state='available' LIMIT 1");
  const [missing] = await rows(
    db,
    'SELECT r.id FROM redemptions r LEFT JOIN receipts rc ON rc.redemption_id=r.id WHERE rc.id IS NULL LIMIT 1',
  );
  await db.execute('UPDATE vouchers SET expires_at=UTC_TIMESTAMP(3)+INTERVAL 5 HOUR WHERE id=?', [
    voucher.id,
  ]);
  await db.execute('UPDATE redemptions SET created_at=UTC_TIMESTAMP(3)-INTERVAL 25 HOUR WHERE id=?', [
    missing.id,
  ]);
  worker();
  assert.match(worker(), /Queued 0 reminders. Processed 0 Test jobs/);
  const reminders = await rows(
    db,
    'SELECT payload FROM message_inbox WHERE delivery_key IN (?,?) ORDER BY delivery_key',
    [`expiry:${voucher.id}`, `receipt:${missing.id}`],
  );
  assert.equal(reminders.length, 2);
  assert.match(reminders[0].payload.message, /^Expiring soon\./);
  assert(reminders[1].payload.url.endsWith(`?receipt=${missing.id}`));
  const [event] = await rows(
    db,
    "SELECT payload FROM delivery_outbox WHERE kind='upmind' AND delivery_key LIKE 'redemption:%' LIMIT 1",
  );
  const reference = `HC-${randomUUID()}`;
  const callback = await job(
    randomUUID(),
    { ...event.payload, redemption: { ...event.payload.redemption, reference }, testTimeoutAfterStore: true },
    'upmind',
  );
  const failed = await job(randomUUID(), {
    testFailures: 8,
    message: 'Private rehearsal',
    to: 'demo@example.test',
  });
  const once = await job(randomUUID(), { testFailures: 1, to: 'demo@example.test' });
  const suppressed = await job(randomUUID(), { transport: 'SMTP', to: 'demo@example.test' });
  const expired = await job(randomUUID(), {});
  const token = randomUUID();
  await db.execute(
    "UPDATE delivery_outbox SET state='leased',attempts=1,lease_token=?,lease_until=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?",
    [token, expired],
  );
  await db.execute(
    'INSERT INTO delivery_attempts(token,job_id,attempt_no,started_at) VALUES(?,?,1,UTC_TIMESTAMP(3)-INTERVAL 31 SECOND)',
    [token, expired],
  );
  const processPath = `${jobs}/process`;
  const results = await Promise.all([send(processPath, admin, {}), send(processPath, other, {}, second)]);
  const counts = await Promise.all(results.map((r) => r.json()));
  assert.equal(counts[0].processed + counts[1].processed, 5);
  const status = async (id: string) => (await expectHttp(200, `${jobs}/${id}/status`, admin)).json();
  const attempts = async (id: string) => (await expectHttp(200, `${jobs}/${id}/attempts`, admin)).json();
  assert.equal((await status(suppressed)).state, 'failed');
  assert.equal((await attempts(expired))[0].outcome, 'expired');
  assert.equal((await attempts(callback))[0].http_status, 504);
  for (const id of [once, callback, expired]) await due(id);
  for (const delay of [60, 300, 1800, 7200, 21600, 43200, 86400]) {
    const [attempt] = await attempts(failed);
    assert.equal((Date.parse(attempt.retry_at) - Date.parse(attempt.finished_at)) / 1000, delay);
    await due(failed);
    worker();
  }
  assert.equal((await status(failed)).state, 'failed');
  assert.equal((await attempts(failed)).length, 8);
  assert.deepEqual(
    (await attempts(once)).map((x: { http_status: number }) => x.http_status),
    [200, 500],
  );
  assert.equal((await status(callback)).state, 'delivered');
  assert.equal(
    (await rows(db, 'SELECT reference FROM fake_upmind_events WHERE reference=?', [reference])).length,
    1,
  );
  const logs = await (await expectHttp(200, `${jobs}?state=failed`, admin)).text();
  assert(!logs.includes('Private rehearsal') && !logs.includes('payload'));
  const resend = `${jobs}/${failed}/resend`;
  const reason = { reason: 'Reconciled local failure' };
  await race(send(resend, admin, reason), send(resend, other, reason, second), 202);
  const otp = await job(`otp:${randomUUID()}`, { code: '000000' });
  await db.execute("UPDATE delivery_outbox SET state='failed' WHERE id=?", [otp]);
  await expectHttp(409, `${jobs}/${otp}/resend`, admin, reason);
  await db.execute(
    'UPDATE sessions SET authenticated_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE user_id=?',
    [other.id],
  );
  await expectHttp(403, edit, other, update);
  await expectHttp(403, `${settings}/check`, other, { channel: 'sms', revision: 1 });
  await db.execute(
    "INSERT INTO delivery_mode(id,mode) VALUES (1,'live') ON DUPLICATE KEY UPDATE mode='live'",
  );
  try {
    assert.equal(spawnSync('php', [artisan, 'campaign:deliver'], { timeout: 30000 }).status, 1);
    await expectHttp(503, processPath, admin, {});
  } finally {
    await db.execute("UPDATE delivery_mode SET mode='test' WHERE id=1");
  }
} finally {
  await db.end();
}
