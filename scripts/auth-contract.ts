import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { addStaff } from '../server/staff.js';
import { hash, otpHash } from '../server/security.js';
import { encrypt, totp } from '../server/mfa.js';
import { rows } from '../server/sql.js';

const port = Number(process.env.DRILL_AUTH_PORT);
assert(port && process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'));
const db = openDatabase();
const base = `http://127.0.0.1:${port}/api`;
async function api(route: string, status: number, body?: object, cookie = '', csrf = '') {
  const res = await fetch(`${base}${route}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.77',
      Cookie: cookie,
      'X-CSRF-Token': csrf,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(res.status, status, `${route} returned ${res.status}`);
  return { cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '', data: await res.json() };
}

try {
  await api('/me', 401);
  await api('/auth/local-admin', 403, { email: 'admin@example.test' });
  const id = randomUUID();
  const email = `${id}@example.test`;
  const password = randomBytes(24).toString('hex');
  await db.execute("INSERT INTO users(id,email,name,role) VALUES (?,?,'Test','customer')", [id, email]);
  const credentials = { email: `staff-${email}`, password, superLogin: false };
  await addStaff(db, { email: credentials.email, password }, id);
  await api('/auth/password', 401, { ...credentials, password: `${password}a` });
  const staff = await api('/auth/password', 200, credentials);
  assert.equal((await api('/me', 200, undefined, staff.cookie)).data.user.staffAccess, true);
  await api('/auth/password', 401, { ...credentials, superLogin: true });
  const [admin] = await rows(db, 'SELECT id FROM users WHERE email=?', [credentials.email]);
  const secret = randomBytes(20).toString('hex');
  await db.execute('INSERT INTO admin_mfa(user_id,secret_encrypted) VALUES (?,?)', [
    admin.id,
    encrypt(secret),
  ]);
  const adminChallenge = (await api('/auth/request', 200, { contact: credentials.email })).data.challengeId;
  const [adminJob] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `otp:${adminChallenge}`,
  ]);
  const adminBody = { challengeId: adminChallenge, code: adminJob.payload.code };
  await api('/auth/verify', 401, adminBody);
  const step = Math.floor(Date.now() / 30000);
  const mfaCode = totp(secret, step);
  const adminSession = await api('/auth/verify', 200, { ...adminBody, mfaCode });
  assert.equal((await api('/me', 200, undefined, adminSession.cookie)).data.user.staffAccess, false);
  await db.execute('DELETE FROM rate_limits WHERE bucket=?', [hash(`otp:contact:${credentials.email}`)]);
  const second = (await api('/auth/request', 200, { contact: credentials.email })).data.challengeId;
  const [secondJob] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `otp:${second}`,
  ]);
  await api('/auth/verify', 401, { challengeId: second, code: secondJob.payload.code, mfaCode });
  await api('/auth/request', 422, { contact: 'invalid' });
  const pending = await api('/auth/request', 200, { email });
  const challengeId = pending.data.challengeId;
  const [outbox] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `otp:${challengeId}`,
  ]);
  assert.equal(outbox.payload.transport, undefined);
  const code = outbox.payload.code;
  const [challenge] = await rows(db, 'SELECT digest FROM otp_challenges WHERE id=?', [challengeId]);
  assert.equal(challenge.digest, otpHash(challengeId, code));
  await api('/auth/request', 429, { email });
  await api('/auth/verify', 401, { challengeId, code: '000000' });
  const login = await api('/auth/verify', 200, { challengeId, code }, staff.cookie);
  await api('/me', 401, undefined, staff.cookie);
  await api('/auth/verify', 401, { challengeId, code });
  assert.equal((await api('/me', 200, undefined, login.cookie)).data.user.id, id);
  assert.match(login.data.csrf, /^[0-9a-f]{64}$/);
  assert.notEqual(login.data.csrf, staff.data.csrf);
  await api('/logout', 403, {}, login.cookie, staff.data.csrf);
  await api('/logout', 403, {}, login.cookie);
  await api('/logout', 200, {}, login.cookie, login.data.csrf);
  await api('/me', 401, undefined, login.cookie);
  const missing = await api('/auth/request', 200, { email: `unknown-${email}` });
  assert.equal(missing.data.message, pending.data.message);
  assert.deepEqual(
    await rows(db, 'SELECT id FROM otp_challenges WHERE id=?', [missing.data.challengeId]),
    [],
  );
  for (const expired of [true, false]) {
    await db.execute('DELETE FROM rate_limits WHERE bucket=?', [hash(`otp:contact:${email}`)]);
    const challengeId = (await api('/auth/request', 200, { contact: email })).data.challengeId;
    const [job] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
      `otp:${challengeId}`,
    ]);
    if (expired)
      await db.execute('UPDATE otp_challenges SET expires_at=UTC_TIMESTAMP(3) WHERE id=?', [challengeId]);
    else for (let n = 0; n < 5; n++) await api('/auth/verify', 401, { challengeId, code: '000000' });
    await api('/auth/verify', 401, { challengeId, code: job.payload.code });
  }
  await db.execute(
    "INSERT INTO delivery_mode(id,mode) VALUES (1,'live') ON DUPLICATE KEY UPDATE mode='live'",
  );
  await api('/auth/request', 503, { email });
  await db.execute("UPDATE delivery_mode SET mode='test' WHERE id=1");
} finally {
  await db.end();
}
