import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { rows } from '../server/sql.js';
import { hash, otpHash } from '../server/security.js';
import { enqueue, runTestWorker } from '../server/deliveries.js';
import { normalizePhone } from '../server/contacts.js';

async function harness() {
  const db = openDatabase();
  process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
  const ip = `198.18.${randomInt(1, 255)}.${randomInt(1, 255)}`;
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  type Session = { cookie: string; csrf: string };
  async function call(path: string, body?: unknown, session?: Session) {
    const response = await fetch(`${base}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': ip,
        ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
    };
  }
  async function user(role = 'customer') {
    const id = randomUUID(),
      email = `phase3-${id}@example.test`;
    await db.execute('INSERT INTO users (id,email,name,role) VALUES (?,?,?,?)', [
      id,
      email,
      'Phase Three Demo',
      role,
    ]);
    return { id, email };
  }
  async function session(id: string) {
    const token = randomUUID(),
      csrf = randomUUID();
    await db.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(token), id, csrf],
    );
    return { cookie: `campaign_test_session=${token}`, csrf };
  }
  async function code(key: string) {
    await runTestWorker(db);
    const [message] = await rows(db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [key]);
    assert.ok(message, `Expected local message for ${key}`);
    return message.payload.code as string;
  }
  async function login(email: string) {
    const requested = await call('/auth/request', { email });
    assert.equal(requested.status, 200);
    const verified = await call('/auth/verify', {
      challengeId: requested.data.challengeId,
      code: await code(`otp:${requested.data.challengeId}`),
    });
    assert.equal(verified.status, 200);
    return { cookie: verified.cookie, csrf: verified.data.csrf };
  }
  return {
    db,
    call,
    user,
    session,
    code,
    login,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await db.end();
    },
  };
}

test('Phone binding requires email proof; login only uses verified contacts; replay, expiry and collisions fail', async () => {
  const h = await harness();
  try {
    const first = await h.user(),
      second = await h.user();
    const phone = `017${String(randomInt(10000000, 99999999))}`;
    const unknown = await h.call('/auth/request', { contact: phone });
    assert.equal(unknown.status, 200);
    assert.equal(
      (await rows(h.db, 'SELECT id FROM otp_challenges WHERE id=?', [unknown.data.challengeId])).length,
      0,
    );
    const emailSession = await h.login(first.email);
    const other = await h.login(second.email);
    const requested = await h.call('/contacts/phone/request', { phone }, emailSession);
    assert.equal(requested.status, 200);
    const challengeId = requested.data.challengeId,
      code = await h.code(`bind:${challengeId}`);
    assert.equal(
      (await h.call('/auth/verify', { challengeId, code })).status,
      401,
      'Binding challenge cannot create a login session',
    );
    assert.equal(
      (await h.call('/contacts/phone/verify', { challengeId, code }, other)).status,
      401,
      'Challenge cannot cross accounts',
    );
    assert.equal(
      (await h.call('/contacts/phone/verify', { challengeId, code: '000000' }, emailSession)).status,
      401,
    );
    assert.equal((await h.call('/contacts/phone/verify', { challengeId, code }, emailSession)).status, 200);
    assert.equal((await h.call('/contacts/phone/verify', { challengeId, code }, emailSession)).status, 401);
    const canonical = normalizePhone(phone);
    const [contact] = await rows(h.db, "SELECT * FROM contacts WHERE kind='phone' AND value=?", [canonical]);
    assert.equal(contact.user_id, first.id);
    // Advance only this fictional contact's cooldown, without touching other rate-limit rows.
    await h.db.execute('DELETE FROM rate_limits WHERE bucket=?', [hash(`otp:contact:${canonical}`)]);
    const phoneRequest = await h.call('/auth/request', { contact: canonical });
    const phoneLogin = await h.call('/auth/verify', {
      challengeId: phoneRequest.data.challengeId,
      code: await h.code(`otp:${phoneRequest.data.challengeId}`),
    });
    assert.equal(phoneLogin.status, 200);
    const phoneSession = { cookie: phoneLogin.cookie, csrf: phoneLogin.data.csrf };
    assert.equal((await h.call('/me', undefined, phoneSession)).data.user.id, first.id);
    assert.equal(
      (
        await h.call(
          '/contacts/phone/request',
          { phone: `018${String(randomInt(10000000, 99999999))}` },
          phoneSession,
        )
      ).status,
      403,
    );
    const collisionId = randomUUID(),
      collisionCode = '123456';
    await h.db.execute(
      'INSERT INTO phone_challenges (id,user_id,phone,digest,expires_at) VALUES (?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))',
      [collisionId, second.id, canonical, otpHash(collisionId, collisionCode)],
    );
    const collision = await h.call(
      '/contacts/phone/verify',
      { challengeId: collisionId, code: collisionCode },
      other,
    );
    assert.equal(collision.status, 409);
    assert.equal(collision.data.error, 'contact_review_required');
    assert.equal(
      (await rows(h.db, "SELECT user_id FROM contacts WHERE kind='phone' AND value=?", [canonical]))[0]
        .user_id,
      first.id,
    );
    assert.equal(
      (
        await rows(
          h.db,
          "SELECT id FROM audit_events WHERE action='contact.collision_review' AND entity_id=?",
          [collisionId],
        )
      ).length,
      1,
    );
    const expired = randomUUID();
    await h.db.execute(
      'INSERT INTO phone_challenges (id,user_id,phone,digest,expires_at) VALUES (?,?,?,?,DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND))',
      [expired, second.id, canonical, otpHash(expired, '123456')],
    );
    assert.equal(
      (await h.call('/contacts/phone/verify', { challengeId: expired, code: '123456' }, other)).status,
      401,
    );
  } finally {
    await h.close();
  }
});

test('Partner invitations require recipient OTP, enforce role boundaries and support revocation', async () => {
  const h = await harness();
  try {
    const admin = await h.user('admin'),
      adminSession = await h.session(admin.id),
      customer = await h.user(),
      customerSession = await h.session(customer.id);
    const [outlet] = await rows(h.db, 'SELECT id FROM outlets WHERE active=TRUE LIMIT 1');
    const invitedEmail = `invite-${randomUUID()}@example.test`;
    assert.equal(
      (
        await h.call(
          '/admin/partner-invitations',
          { email: invitedEmail, name: 'Invite Demo', outletIds: [outlet.id] },
          customerSession,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await h.call(
          '/admin/partner-invitations',
          { email: customer.email, name: 'No promotion', outletIds: [outlet.id] },
          adminSession,
        )
      ).status,
      409,
    );
    const invite = await h.call(
      '/admin/partner-invitations',
      { email: invitedEmail, name: 'Invite Demo', outletIds: [outlet.id] },
      adminSession,
    );
    assert.equal(invite.status, 201);
    await runTestWorker(h.db);
    const [mail] = await rows(h.db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
      `invitation:${invite.data.id}`,
    ]);
    const invitationToken = mail.payload.url.split('/').at(-1);
    const unknown = await h.call('/auth/request', { email: invitedEmail });
    assert.equal(
      (await rows(h.db, 'SELECT id FROM otp_challenges WHERE id=?', [unknown.data.challengeId])).length,
      0,
    );
    await h.db.execute('DELETE FROM rate_limits WHERE bucket=?', [hash(`otp:contact:${invitedEmail}`)]);
    const endpoint = `/admin/partner-invitations/${invite.data.id}`;
    assert.equal((await h.call(`${endpoint}/link`, {}, adminSession)).data.url, mail.payload.url);
    assert.equal((await h.call(`${endpoint}/resend`, {}, customerSession)).status, 403);
    assert.equal((await h.call(`${endpoint}/resend`, {}, adminSession)).status, 200);
    const request = await h.call('/auth/request', { email: invitedEmail, invitationToken });
    assert.equal(request.status, 200);
    assert.equal(
      (await rows(h.db, 'SELECT id FROM users WHERE email=?', [invitedEmail])).length,
      0,
      'Invitation alone cannot create an account',
    );
    const verified = await h.call('/auth/verify', {
      challengeId: request.data.challengeId,
      code: await h.code(`otp:${request.data.challengeId}`),
    });
    assert.equal(verified.status, 200);
    const memberSession = { cookie: verified.cookie, csrf: verified.data.csrf };
    const me = await h.call('/me', undefined, memberSession);
    assert.equal(me.data.user.role, 'partner');
    const outlets = await h.call('/outlets', undefined, memberSession);
    assert.deepEqual(
      outlets.data.map(
        (o: { id: string; code: string; legacy_code?: string; numeric_code?: string }) => o.id,
      ),
      [outlet.id],
    );
    assert.equal((await h.call('/admin/overview', undefined, memberSession)).status, 403);
    const removed = await h.call(
      '/admin/partner-memberships/remove',
      { userId: me.data.user.id, outletId: outlet.id, reason: 'Test access removal' },
      adminSession,
    );
    assert.equal(removed.status, 200);
    assert.equal((await h.call('/me', undefined, memberSession)).status, 401);
    assert.equal(
      (await rows(h.db, 'SELECT * FROM memberships WHERE user_id=?', [me.data.user.id])).length,
      0,
    );
    const revokedEmail = `revoked-${randomUUID()}@example.test`;
    const revocable = await h.call(
      '/admin/partner-invitations',
      { email: revokedEmail, name: 'Revoked Demo', outletIds: [outlet.id] },
      adminSession,
    );
    await runTestWorker(h.db);
    const [revokedMail] = await rows(h.db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
      `invitation:${revocable.data.id}`,
    ]);
    const pending = await h.call('/auth/request', {
      email: revokedEmail,
      invitationToken: revokedMail.payload.url.split('/').at(-1),
    });
    const pendingCode = await h.code(`otp:${pending.data.challengeId}`);
    assert.equal(
      (
        await h.call(
          `/admin/partner-invitations/${revocable.data.id}/revoke`,
          { reason: 'Test invitation revocation' },
          adminSession,
        )
      ).status,
      200,
    );
    assert.equal(
      (await h.call('/auth/verify', { challengeId: pending.data.challengeId, code: pendingCode })).status,
      401,
    );
    assert.equal((await rows(h.db, 'SELECT id FROM users WHERE email=?', [revokedEmail])).length, 0);
  } finally {
    await h.close();
  }
});

test('Admin TOTP admits one concurrent login; offline recovery revokes old sessions and challenges', async () => {
  const { encrypt, totp } = await import('../server/mfa.js');
  const { randomBytes } = await import('node:crypto');
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const fs = await import('node:fs/promises');
  const h = await harness();
  try {
    const admin = await h.user('admin'),
      secret = randomBytes(20).toString('hex');
    await h.db.execute('INSERT INTO admin_mfa (user_id,secret_encrypted) VALUES (?,?)', [
      admin.id,
      encrypt(secret),
    ]);
    const ids = [randomUUID(), randomUUID()];
    for (const id of ids)
      await h.db.execute(
        'INSERT INTO otp_challenges (id,email,digest,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))',
        [id, admin.email, otpHash(id, '123456')],
      );
    const mfaCode = totp(secret, Math.floor(Date.now() / 30000));
    const responses = await Promise.all(
      ids.map((challengeId) => h.call('/auth/verify', { challengeId, code: '123456', mfaCode })),
    );
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 401]);
    const before = (await rows(h.db, 'SELECT secret_encrypted FROM admin_mfa WHERE user_id=?', [admin.id]))[0]
      .secret_encrypted;
    await fs.mkdir('private', { recursive: true, mode: 0o700 });
    const files = new Set(await fs.readdir('private'));
    await promisify(execFile)(process.execPath, [
      '--import',
      'tsx',
      'scripts/provision-admin.ts',
      admin.email,
      '--recover',
      '--reason',
      'Automated fictional recovery verification',
    ]);
    assert.equal((await rows(h.db, 'SELECT * FROM sessions WHERE user_id=?', [admin.id])).length, 0);
    assert.equal(
      (await rows(h.db, 'SELECT * FROM otp_challenges WHERE email=? AND consumed_at IS NULL', [admin.email]))
        .length,
      0,
    );
    assert.notEqual(
      (await rows(h.db, 'SELECT secret_encrypted FROM admin_mfa WHERE user_id=?', [admin.id]))[0]
        .secret_encrypted,
      before,
    );
    assert.equal(
      (
        await rows(h.db, "SELECT id FROM audit_events WHERE action='admin.mfa_recovered' AND entity_id=?", [
          admin.id,
        ])
      ).length,
      1,
    );
    for (const file of await fs.readdir('private'))
      if (!files.has(file) && file.startsWith('admin-onboarding-')) {
        const body = await fs.readFile(`private/${file}`, 'utf8');
        if (body.includes(encodeURIComponent(admin.email))) await fs.unlink(`private/${file}`);
      }
  } finally {
    await h.close();
  }
});

test('Test admin requires a valid single-use inbox OTP and loses access when the flag is removed', async () => {
  const prior = { ...process.env };
  const h = await harness();
  try {
    Object.assign(process.env, {
      APP_MODE: 'test',
      TEST_ADMIN_MFA_REQUIRED: 'false',
      LOCAL_DEMO_ADMIN: 'false',
    });
    const email = 'admin@example.test';
    const other = await h.user('admin');
    const denied = await h.call('/auth/request', { email: other.email });
    assert.equal(
      (await rows(h.db, 'SELECT id FROM otp_challenges WHERE id=?', [denied.data.challengeId])).length,
      0,
    );
    const request = await h.call('/auth/request', { email });
    assert.equal(request.data.testOtpOnly, true);
    const challengeId = request.data.challengeId;
    const code = await h.code(`otp:${challengeId}`);
    const { execFileSync } = await import('node:child_process');
    const inbox = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/inbox.ts', email], {
      encoding: 'utf8',
    });
    assert.ok(inbox.includes(` = ${code}`));
    assert.equal((await h.call('/auth/verify', { challengeId, code: '000000' })).status, 401);
    const login = await h.call('/auth/verify', { challengeId, code });
    assert.equal(login.status, 200);
    const session = { cookie: login.cookie, csrf: login.data.csrf };
    assert.equal((await h.call('/me', undefined, session)).data.user.role, 'admin');
    assert.equal((await h.call('/auth/verify', { challengeId, code })).status, 401);
    delete process.env.TEST_ADMIN_MFA_REQUIRED;
    assert.equal((await h.call('/me', undefined, session)).status, 401);
  } finally {
    process.env = prior;
    await h.close();
  }
});

test(
  'Password administrators manage staff, settings and manual vouchers',
  { skip: process.env.DISPOSABLE_OWNER_TEST !== 'yes' },
  async () => {
    const h = await harness();
    try {
      const { addStaff, owner } = await import('../server/staff.js');
      const password = randomUUID(),
        email = `${randomUUID()}@example.test`;
      await addStaff(h.db, { email: owner, password });
      const login = await h.call('/auth/password', { email: owner, password, superLogin: true });
      assert.equal(login.status, 200);
      assert.ok(login.cookie);
      assert.equal(login.data.challengeId, undefined);
      assert.equal((await rows(h.db, 'SELECT id FROM otp_challenges WHERE email=?', [owner])).length, 0);
      assert.equal(
        (await h.call('/auth/password', { email: owner, password, superLogin: false })).status,
        401,
      );
      assert.equal(
        (await h.call('/auth/password', { email: owner, password: randomUUID(), superLogin: true })).status,
        401,
      );
      const session = { cookie: login.cookie, csrf: login.data.csrf };
      const access = await h.call('/admin/delivery-settings/access', undefined, session);
      assert.equal(access.data.manage, true);
      assert.equal(access.data.superUser, true);
      const regular = await h.session((await h.user('admin')).id);
      assert.equal((await h.call('/admin/delivery-settings/access', undefined, regular)).data.manage, false);
      assert.equal((await h.call('/admin/delivery-settings', {}, regular)).status, 403);
      const key = process.env.TEST_ENCRYPTION_KEY;
      const sms = {
        channel: 'sms',
        provider: 'BulkSMSBD',
        sender: 'Hosting.com',
        secret: 'fake',
        revision: 0,
      };
      try {
        delete process.env.TEST_ENCRYPTION_KEY;
        const failure = await h.call('/admin/delivery-settings', sms, session);
        assert.equal(failure.data.error, 'encryption_key');
      } finally {
        process.env.TEST_ENCRYPTION_KEY = key;
      }
      for (const input of [
        sms,
        {
          channel: 'email',
          host: 'mail.example.org',
          port: 587,
          tls: 'STARTTLS',
          username: 'test@example.org',
          sender: 'test@example.org',
          secret: 'fake',
          revision: 0,
        },
      ]) {
        const existing = (await h.call('/admin/delivery-settings', undefined, session)).data.find(
          (item: { channel: string }) => item.channel === input.channel,
        );
        const saved = await h.call(
          '/admin/delivery-settings',
          { ...input, revision: existing?.revision ?? 0 },
          session,
        );
        assert.equal(saved.status, 200);
        const checked = await h.call(
          '/admin/delivery-settings/check',
          { channel: input.channel, revision: saved.data.revision },
          session,
        );
        assert.equal(checked.status, 200);
      }
      assert.equal(access.data.mode, 'test');
      const modePath = '/admin/delivery-settings/mode';
      assert.equal((await h.call(modePath, { mode: 'live', revision: 0 }, regular)).status, 403);
      const original = { ...process.env };
      try {
        Object.assign(process.env, {
          TEST_SMTP_HOST: 'mail.example.org',
          EMAIL_DELIVERY_MODE: 'allowlist',
          SMS_DELIVERY_MODE: 'allowlist',
          TEST_EMAIL_ALLOWLIST: '*',
          TEST_SMS_ALLOWLIST: '8801*',
        });
        const to = '01712345678';
        assert.equal(await enqueue(h.db, randomUUID(), 'sms', { to }), false);
        const live = await h.call(modePath, { mode: 'live', revision: access.data.revision }, session);
        assert.equal(live.status, 200, JSON.stringify(live.data));
        const key = randomUUID();
        assert.equal(await enqueue(h.db, key, 'sms', { to }), true);
        assert.equal(await enqueue(h.db, randomUUID(), 'email', { to: 'recipient@example.org' }), true);
        assert.equal(
          (await h.call(modePath, { mode: 'test', revision: live.data.revision }, session)).status,
          200,
        );
        assert.equal(await enqueue(h.db, randomUUID(), 'email', { to: 'recipient@example.org' }), false);
        await runTestWorker(h.db);
        const [stopped] = await rows(
          h.db,
          'SELECT state,last_error FROM delivery_outbox WHERE delivery_key=?',
          [key],
        );
        assert.equal(stopped.state, 'failed');
        assert.match(stopped.last_error, /suppressed/);
      } finally {
        for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
        Object.assign(process.env, original);
      }
      assert.equal((await h.call('/admin/users', { email, password }, session)).status, 201);
      const staff = await h.call('/auth/password', { email, password, superLogin: false });
      assert.equal(staff.status, 200);
      const admin = { cookie: staff.cookie, csrf: staff.data.csrf };
      assert.equal((await h.call('/admin/delivery-settings/access', undefined, admin)).data.manage, true);
      const list = await h.call('/admin/users', undefined, admin);
      assert.ok(!JSON.stringify(list.data).includes('password_hash'));
      const target = list.data.find((u: { email: string; owner: boolean; id: string }) => u.email === email);
      const root = list.data.find((u: { email: string; owner: boolean; id: string }) => u.owner);
      assert.equal((await h.call(`/admin/users/${root.id}/password`, { password }, admin)).status, 403);
      assert.equal(
        (await h.call('/admin/users', { email: `${randomUUID()}@example.test`, password }, admin)).status,
        201,
      );
      const [campaign] = (await h.call('/admin/issue-options', undefined, admin)).data;
      const customer = {
        email: `${randomUUID()}@example.test`,
        invoiceNumber: randomUUID(),
        phone: '01712345678',
        campaignId: campaign.id,
        sendSms: true,
        confirmed: true,
      };
      assert.equal((await h.call('/admin/customers', customer, admin)).status, 422);
      const { signInvoice } = await import('../server/domain/signature.js');
      async function payment(invoiceNumber: string) {
        const previous = process.env.TEST_UPMIND_REVIEW_ONLY;
        process.env.TEST_UPMIND_REVIEW_ONLY = 'true';
        try {
          const { issue } = await import('../server/issuance.js');
          const response = await issue(h.db, {
            email: customer.email,
            phone: customer.phone,
            invoiceNumber,
            validatedCode: signInvoice(invoiceNumber, customer.email, process.env.TEST_SIGNING_SECRET!),
          });
          assert.equal(response.code, 202);
        } finally {
          if (previous === undefined) delete process.env.TEST_UPMIND_REVIEW_ONLY;
          else process.env.TEST_UPMIND_REVIEW_ONLY = previous;
        }
      }
      const exception = {
        ...customer,
        customInvoice: true,
        invoiceNumber: `EX-${randomUUID()}`,
        email: `${randomUUID()}@example.test`,
        phone: '01923456879',
      };
      assert.equal((await h.call('/admin/customers', exception, admin)).status, 422);
      const approved = { ...exception, exceptionReason: 'Goodwill adjustment' };
      assert.equal((await h.call('/admin/customers', approved, regular)).status, 403);
      const special = await h.call('/admin/customers', approved, admin);
      assert.equal(special.status, 201, JSON.stringify(special.data));
      assert.equal(special.data.invoiceNumber, `SPECIAL:${exception.invoiceNumber.toUpperCase()}`);
      assert.equal(
        (
          await h.call(
            '/admin/customers',
            { ...approved, invoiceNumber: approved.invoiceNumber.toLowerCase() },
            admin,
          )
        ).status,
        409,
      );
      const [custom] = await rows(
        h.db,
        'SELECT r.eligibility,v.source,v.id FROM invoice_requests r JOIN vouchers v ON v.request_id=r.id WHERE invoice_number=?',
        [special.data.invoiceNumber],
      );
      assert.equal(custom.eligibility, 'review');
      assert.equal(custom.source, 'manual');
      const [log] = await rows(
        h.db,
        "SELECT detail FROM audit_events WHERE entity_id=? AND action='customer.voucher_issued'",
        [custom.id],
      );
      assert.equal(log.detail.reason, approved.exceptionReason);
      const notices = await rows(h.db, 'SELECT payload FROM delivery_outbox WHERE delivery_key IN (?,?)', [
        `manual-email:${custom.id}`,
        `manual-voucher:${custom.id}`,
      ]);
      assert.equal(notices.length, 2);
      assert.ok(
        notices.every(
          (n) =>
            n.payload.message.includes(special.data.invoiceNumber) &&
            !n.payload.message.includes(approved.exceptionReason),
        ),
      );
      await payment(customer.invoiceNumber);
      assert.equal(
        (await h.call('/admin/customers', { ...approved, invoiceNumber: customer.invoiceNumber }, admin))
          .status,
        409,
      );
      assert.equal(
        (
          await h.call(
            '/admin/customers/check-invoice',
            { email: customer.email, invoiceNumber: customer.invoiceNumber },
            admin,
          )
        ).status,
        200,
      );
      assert.equal((await h.call('/admin/customers', { ...customer, email }, admin)).status, 409);
      const result = await h.call('/admin/customers', customer, admin);
      assert.equal(result.status, 201, JSON.stringify(result.data));
      assert.match(result.data.code, /^HC-[0-9]{4}$/);
      assert.equal((await h.call('/admin/customers', customer, admin)).status, 409);
      const invoiceNumber = randomUUID();
      await payment(invoiceNumber);
      const second = await h.call('/admin/customers', { ...customer, invoiceNumber }, admin);
      assert.equal(second.status, 201);
      assert.notEqual(second.data.code, result.data.code);
      const partner = await h.call('/admin/partners', { name: 'Coffee outlet' }, admin);
      const branch = await h.call(
        '/admin/partner-outlets',
        { partnerId: partner.data.id, name: 'Dhaka', address: 'Dhaka 1212', pin: 'a#' },
        admin,
      );
      assert.equal(branch.status, 201, JSON.stringify(branch.data));
      assert.match(branch.data.code, /^BR-[0-9]{4}$/);
      const [account] = await rows(h.db, 'SELECT id FROM users WHERE email=?', [customer.email]);
      const accountSession = await h.session(account.id);
      const vouchers = await h.call('/vouchers', undefined, accountSession);
      assert.equal(vouchers.data.length, 2);
      assert.ok(
        vouchers.data.every((v: { code: string; outlets: { code: string; id: string }[] }) =>
          v.outlets.some(
            (o: { id: string; code: string; legacy_code?: string; numeric_code?: string }) =>
              o.code === branch.data.code,
          ),
        ),
      );
      const legacy = await h.call(
        '/admin/partner-outlets',
        { partnerId: partner.data.id, name: 'Old branch', address: 'Dhaka 1200', publish: 'no' },
        admin,
      );
      const previous = 'BR-6AE0890A25CC';
      await h.db.execute('UPDATE outlets SET code=? WHERE id=?', [previous, legacy.data.id]);
      const published = await h.call(`/admin/partner-outlets/${legacy.data.id}/publish`, {}, admin);
      assert.equal(published.status, 200);
      assert.match(published.data.code, /^BR-[0-9]{4}$/);
      const refreshed = await h.call('/vouchers', undefined, accountSession);
      assert.ok(
        refreshed.data[0].outlets.some(
          (o: { id: string; code: string; legacy_code?: string; numeric_code?: string }) =>
            o.code === published.data.code && o.legacy_code === previous,
        ),
      );
      const numeric = branch.data.code.slice(3);
      await h.db.execute('UPDATE outlets SET code=? WHERE id=?', [numeric, branch.data.id]);
      const upgraded = await h.call(`/admin/partner-outlets/${branch.data.id}/publish`, {}, admin);
      assert.equal(upgraded.data.code, branch.data.code);
      assert.ok(
        (await h.call('/vouchers', undefined, accountSession)).data[0].outlets.some(
          (o: { id: string; code: string; legacy_code?: string; numeric_code?: string }) =>
            o.numeric_code === numeric,
        ),
      );
      const created = await h.call(
        '/admin/campaigns',
        {
          name: 'Coffee',
          description: 'Dhaka',
          offer: 'Free drink',
          terms: 'One time',
          facePoisha: 50000,
          validityDays: 30,
          startsAt: new Date().toISOString(),
          endsAt: new Date(Date.now() + 86400000).toISOString(),
          state: 'active',
          automatic: false,
          outletIds: [branch.data.id],
        },
        admin,
      );
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const check = await h.call(
        '/intents',
        {
          voucherId: vouchers.data.find(
            (v: { code: string; outlets: { code: string; id: string }[] }) => v.code === second.data.code,
          ).id,
          outletId: branch.data.id,
          bill: '300',
          acknowledged: true,
        },
        accountSession,
      );
      assert.equal(check.status, 201);
      const redeemed = await h.call(
        `/intents/${check.data.id}/confirm`,
        { pin: 'a#', idempotencyKey: randomUUID() },
        accountSession,
      );
      assert.ok([200, 201].includes(redeemed.status), JSON.stringify(redeemed.data));
      const messages = await rows(
        h.db,
        "SELECT payload FROM delivery_outbox WHERE delivery_key LIKE 'manual-voucher:%' AND payload LIKE ?",
        [`%${customer.invoiceNumber}%`],
      );
      assert.equal(messages.length, 1);
      assert.ok(messages[0].payload.message.includes(result.data.code));
      assert.equal(messages[0].payload.to, '+8801712345678');
      const customers = await h.call(`/admin/list/customers?page=1&q=${customer.email}`, undefined, admin);
      assert.equal(customers.data.items[0].phone, '+8801712345678');
      const mail = await rows(
        h.db,
        "SELECT payload FROM delivery_outbox WHERE delivery_key LIKE 'manual-email:%' AND payload LIKE ?",
        [`%${customer.invoiceNumber}%`],
      );
      assert.equal(mail.length, 1);
      assert.equal(mail[0].payload.to, customer.email);
      assert.ok(mail[0].payload.message.includes(result.data.code));
      assert.ok(mail[0].payload.message.includes(customer.invoiceNumber));
      const jobId = randomUUID();
      await h.db.execute(
        "INSERT INTO delivery_outbox(id,delivery_key,kind,payload,next_run,queued_at,last_error,attempts) VALUES (?,?,'sms','{}',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 1 HOUR),UTC_TIMESTAMP(),'BulkSMSBD 1032 · Server IP not whitelisted',3)",
        [jobId, `manual-voucher:${jobId}`],
      );
      const retry = `/admin/deliveries/${jobId}/resend`;
      assert.equal((await h.call(retry, { reason: 'IP approved' }, admin)).status, 202);
      assert.equal((await h.call(retry, { reason: 'IP approved' }, admin)).status, 409);
      const [retryJob] = await rows(h.db, 'SELECT attempts,last_error FROM delivery_outbox WHERE id=?', [
        jobId,
      ]);
      assert.equal(retryJob.attempts, 3);
      assert.equal(retryJob.last_error, null);
      const [issued] = await rows(
        h.db,
        'SELECT v.id,v.user_id,vo.outlet_id FROM vouchers v JOIN voucher_outlets vo ON vo.voucher_id=v.id JOIN outlets o ON o.id=vo.outlet_id AND o.active=1 WHERE v.code=?',
        [result.data.code],
      );
      const intent = await h.call(
        '/intents',
        { voucherId: issued.id, outletId: issued.outlet_id, bill: '400', acknowledged: true },
        await h.session(issued.user_id),
      );
      assert.equal(intent.status, 201);
      assert.match(intent.data.acknowledgement, /non-refundable/);
      assert.equal(intent.data.phone_verified, false);
      const request = await h.call('/auth/request', { contact: '8801712345678' });
      const challengeId = request.data.challengeId,
        code = await h.code(`otp:${challengeId}`);
      assert.equal((await h.call('/auth/verify', { challengeId, code: '000000' })).status, 401);
      assert.equal(
        (await rows(h.db, "SELECT id FROM contacts WHERE user_id=? AND kind='phone'", [issued.user_id]))
          .length,
        0,
      );
      const verified = await h.call('/auth/verify', { challengeId, code });
      assert.equal(verified.status, 200);
      assert.equal(
        (await h.call('/me', undefined, { cookie: verified.cookie, csrf: verified.data.csrf })).data.user.id,
        issued.user_id,
      );
      assert.equal((await h.call('/auth/verify', { challengeId, code })).status, 401);
      const testId = randomUUID();
      await h.db.execute(
        "INSERT INTO delivery_outbox(id,delivery_key,kind,payload,next_run,queued_at,state) VALUES (?,?,'sms',?,UTC_TIMESTAMP(),UTC_TIMESTAMP(),'delivered')",
        [
          testId,
          `provider-test:${testId}`,
          JSON.stringify({ transport: 'BulkSMSBD', template: 'delivery_test', message: 'secret' }),
        ],
      );
      const path = `/admin/deliveries/${testId}`;
      assert.equal((await h.call(`${path}/confirm-receipt`, {}, admin)).status, 200);
      const status = await h.call(`${path}/status`, undefined, admin);
      assert.equal(status.data.confirmed, true);
      assert.ok(!JSON.stringify(status.data).includes('secret'));
      assert.equal((await h.call(`/admin/deliveries/${jobId}/confirm-receipt`, {}, admin)).status, 409);
      const replacement = randomUUID();
      assert.equal(
        (await h.call(`/admin/users/${target.id}/password`, { password: replacement }, session)).status,
        200,
      );
      assert.equal((await h.call('/me', undefined, admin)).status, 401);
      assert.equal((await h.call('/auth/password', { email, password, superLogin: false })).status, 401);
      const oldLogin = await h.call('/auth/password', { email, password: replacement, superLogin: false });
      assert.equal(oldLogin.status, 200);
      const oldSession = { cookie: oldLogin.cookie, csrf: oldLogin.data.csrf };
      const pathManage = `/admin/users/${target.id}/manage`;
      const remove = { action: 'remove', previous: email, confirmed: true };
      assert.equal((await h.call(pathManage, remove, oldSession)).status, 403);
      assert.equal(
        (await h.call(`/admin/users/${root.id}/manage`, { ...remove, previous: root.email }, oldSession))
          .status,
        403,
      );
      const next = `${randomUUID()}@example.test`;
      const change = { action: 'email', previous: email, email: next };
      assert.equal((await h.call(pathManage, { ...change, email: customer.email }, session)).status, 409);
      assert.equal((await h.call(pathManage, change, session)).status, 200);
      assert.equal((await h.call('/me', undefined, oldSession)).status, 401);
      assert.equal(
        (await h.call('/auth/password', { email, password: replacement, superLogin: false })).status,
        401,
      );
      const login2 = await h.call('/auth/password', {
        email: next,
        password: replacement,
        superLogin: false,
      });
      assert.equal(login2.status, 200);
      assert.equal((await h.call(pathManage, remove, session)).status, 409);
      assert.equal((await h.call(pathManage, { ...remove, previous: next }, session)).status, 200);
      assert.equal(
        (await h.call('/me', undefined, { cookie: login2.cookie, csrf: login2.data.csrf })).status,
        401,
      );
      assert.equal(
        (await h.call('/auth/password', { email: next, password: replacement, superLogin: false })).status,
        401,
      );
      assert.ok(
        !(await h.call('/admin/users', undefined, session)).data.some(
          (u: { email: string; owner: boolean; id: string }) => u.id === target.id,
        ),
      );
      assert.equal(
        (
          await rows(
            h.db,
            "SELECT id FROM audit_events WHERE entity_id=? AND action IN ('admin.email_changed','admin.removed')",
            [target.id],
          )
        ).length,
        2,
      );
    } finally {
      await h.close();
    }
  },
);
