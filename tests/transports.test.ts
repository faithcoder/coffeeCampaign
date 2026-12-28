import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, bulk, normalize } from '../server/transports.js';

test('Test delivery requires explicit approval and a single destination', () => {
  process.env.APP_MODE = 'test';
  process.env.TEST_SMS_ALLOWLIST = '01712345678';
  process.env.SMS_DELIVERY_MODE = 'local';
  assert.equal(allowed('sms', '+8801712345678'), false);
  process.env.SMS_DELIVERY_MODE = 'allowlist';
  assert.equal(allowed('sms', '+8801712345678'), true);
  assert.equal(allowed('sms', '01712345678,01812345678'), false);
  assert.equal(normalize('email', 'one@example.org,two@example.org'), '');
  assert.equal(normalize('email', 'admin@example.test'), '');
});
test('BulkSMSBD form, error, and balance responses', async (t) => {
  let result: Record<string, unknown> = { response_code: 202 };
  const fake = t.mock.method(globalThis, 'fetch', async () => Response.json(result));
  const message = 'Your Hosting.com OTP is 123456';
  assert.equal(await bulk('dummy', 'Hosting.com', '01712345678', message), 'SMS submitted');
  const [url, opts] = fake.mock.calls[0].arguments;
  assert.ok(opts?.body instanceof URLSearchParams);
  assert.equal(url, 'https://bulksmsbd.net/api/smsapi');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.body.get('message'), message);
  assert.equal(opts.body.get('number'), '8801712345678');
  result = { response_code: 1032 };
  await assert.rejects(bulk('dummy', 'Hosting.com', '01712345678', message), /whitelisted/);
  result = { balance: '25.00' };
  assert.equal(await bulk('dummy', 'Hosting.com'), 'Balance 25.00');
});

test('SMTP requires the pinned host and approved single mailbox', async (t) => {
  const { default: mailer } = await import('nodemailer');
  const { provider } = await import('../server/transports.js');
  const { encrypt } = await import('../server/mfa.js');
  process.env.TEST_ENCRYPTION_KEY = '1'.repeat(64);
  process.env.APP_MODE = 'test';
  process.env.EMAIL_DELIVERY_MODE = 'allowlist';
  process.env.TEST_SMTP_HOST = 'mail.example.org';
  process.env.TEST_EMAIL_ALLOWLIST = 'recipient@example.org';
  const configuration = {
    host: 'mail.example.org',
    username: 'demo@example.org',
    sender: 'demo@example.org',
    port: 587,
    tls: 'STARTTLS',
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- This isolated SMTP fixture implements only execute, without a network pool.
  const db: any = { execute: async () => [[{ configuration, encrypted_secret: encrypt('dummy') }], []] };
  const sendMail = t.mock.fn(async () => ({ accepted: ['recipient@example.org'] }));
  const mock = t.mock.method(mailer, 'createTransport', () => ({ sendMail, verify: async () => true }));
  await assert.rejects(provider(db, 'email', { to: 'other@example.org' }));
  assert.equal(mock.mock.calls.length, 0);
  await provider(db, 'email', { to: 'recipient@example.org', message: 'test' });
  assert.equal(sendMail.mock.calls.length, 1);
  configuration.host = 'unexpected.example.org';
  await assert.rejects(provider(db, 'email'), /SMTP host/);
});

test('Broad delivery is channel-specific and requires valid individual recipients', async () => {
  const { normalizePhone } = await import('../server/contacts.js');
  const previous = { ...process.env };
  try {
    Object.assign(process.env, {
      APP_MODE: 'test',
      EMAIL_DELIVERY_MODE: 'allowlist',
      SMS_DELIVERY_MODE: 'allowlist',
      TEST_EMAIL_ALLOWLIST: '*',
      TEST_SMS_ALLOWLIST: '8801*',
    });
    for (const prefix of '3456789') {
      const suffix = `1${prefix}12345678`;
      for (const start of ['0', '880', '+880']) {
        assert.ok(allowed('sms', start + suffix));
        assert.equal(normalizePhone(start + suffix), `+880${suffix}`);
      }
    }
    for (const number of ['01212345678', '+12125551234', '0171234567', '01712345678,01812345678', '8801*'])
      assert.ok(!allowed('sms', number));
    assert.ok(allowed('email', 'visitor+tag@example.com'));
    for (const address of ['admin@example.test', 'bad', 'one@example.org,two@example.org'])
      assert.ok(!allowed('email', address));
    process.env.TEST_SMS_ALLOWLIST = '*';
    assert.ok(!allowed('sms', '01712345678'));
    process.env.EMAIL_DELIVERY_MODE = 'local';
    assert.ok(!allowed('email', 'visitor@example.com'));
  } finally {
    for (const k of [
      'APP_MODE',
      'EMAIL_DELIVERY_MODE',
      'SMS_DELIVERY_MODE',
      'TEST_EMAIL_ALLOWLIST',
      'TEST_SMS_ALLOWLIST',
    ]) {
      if (previous[k] === undefined) delete process.env[k];
      else process.env[k] = previous[k];
    }
  }
});
