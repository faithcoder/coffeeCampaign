import { demoEmail } from './local-admin.js';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Pool } from 'mysql2/promise';
import { rows, transaction, HttpError } from './sql.js';
import { audit } from './security.js';

export const owner = 'abdullah.alarif@hosting.com';
export const credentials = z
  .object({ email: z.email().max(254).toLowerCase(), password: z.string().min(12).max(128) })
  .strict();
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}
export async function addStaff(pool: Pool, input: unknown, actor?: string) {
  const { email, password } = credentials.parse(input);
  if (email === demoEmail || !actor !== (email === owner))
    throw new HttpError(403, 'reserved', 'Reserved account.');
  const salt = randomBytes(16).toString('hex'),
    encoded = `${salt}:${(await derive(password, salt)).toString('hex')}`;
  return transaction(pool, async (db) => {
    const id = randomUUID();
    try {
      await db.execute("INSERT INTO users(id,email,name,role) VALUES (?,?,?,'admin')", [
        id,
        email,
        actor ? email.slice(0, 120) : 'Super Admin',
      ]);
    } catch (e) {
      if (!(e instanceof Error && 'code' in e)) throw e;
      if (e.code === 'ER_DUP_ENTRY')
        throw new HttpError(409, 'exists', 'Email already registered. Existing access was preserved.');
      throw e;
    }
    await db.execute('INSERT INTO staff_credentials(user_id,password_hash) VALUES (?,?)', [id, encoded]);
    await audit(db, actor ?? id, 'admin.created', id);
  });
}
export async function authenticateStaff(pool: Pool, email: string, password: string) {
  const [account] = await rows(
    pool,
    "SELECT u.id,u.email,c.password_hash FROM users u JOIN staff_credentials c ON u.id=c.user_id WHERE u.email=? AND u.role='admin'",
    [email],
  );
  const [salt, digest] = account?.password_hash.split(':') ?? ['dummy', '00'.repeat(64)];
  const valid = timingSafeEqual(await derive(password, salt), Buffer.from(digest, 'hex'));
  if (!account || !valid || account.email !== email)
    throw new HttpError(401, 'invalid_login', 'Check your email and password.');
  return { id: account.id as string, hash: account.password_hash as string };
}

export async function resetStaff(
  pool: Pool,
  id: string,
  input: unknown,
  actor: { id: string; superUser: boolean },
) {
  const { password } = credentials.pick({ password: true }).parse(input);
  const salt = randomBytes(16).toString('hex'),
    encoded = `${salt}:${(await derive(password, salt)).toString('hex')}`;
  await transaction(pool, async (db) => {
    const [target] = await rows(
      db,
      "SELECT u.email FROM users u JOIN staff_credentials c ON c.user_id=u.id WHERE u.id=? AND u.role='admin' FOR UPDATE",
      [id],
    );
    if (!target || (target.email === owner && (!actor.superUser || actor.id !== id)))
      throw new HttpError(403, 'protected', 'This account cannot be reset from your session.');
    await db.execute('UPDATE staff_credentials SET password_hash=? WHERE user_id=?', [encoded, id]);
    await db.execute('DELETE FROM sessions WHERE user_id=?', [id]);
    await db.execute(
      'UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE email=? AND consumed_at IS NULL',
      [target.email],
    );
    await audit(db, actor.id, 'admin.password_reset', id);
  });
}

export async function changeStaff(pool: Pool, id: string, actor: string, input: unknown) {
  const change = z
    .discriminatedUnion('action', [
      z.object({ action: z.literal('email'), previous: z.string(), email: credentials.shape.email }).strict(),
      z.object({ action: z.literal('remove'), previous: z.string(), confirmed: z.literal(true) }).strict(),
    ])
    .parse(input);
  await transaction(pool, async (db) => {
    const [user] = await rows(db, "SELECT email FROM users WHERE id=? AND role='admin' FOR UPDATE", [id]);
    if (!user || user.email === owner || id === actor || user.email.startsWith('removed:'))
      throw new HttpError(403, 'protected', 'You cannot change this administrator.');
    if (user.email !== change.previous)
      throw new HttpError(409, 'stale', 'Account changed. Refresh and try again.');
    const remove = change.action === 'remove';
    // Keep the actor ID for financial and audit records. No sign-in accepts this tombstone.
    const email = remove ? `removed:${id}` : change.email;
    if (!remove && (email === owner || email === demoEmail || email === user.email))
      throw new HttpError(422, 'reserved', 'Choose a different, non-reserved email.');
    try {
      await db.execute('UPDATE users SET email=?,name=? WHERE id=?', [
        email,
        remove ? 'Removed administrator' : email.slice(0, 120),
        id,
      ]);
    } catch (e) {
      if (!(e instanceof Error && 'code' in e)) throw e;
      if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'exists', 'Email already registered.');
      throw e;
    }
    await db.execute('DELETE FROM sessions WHERE user_id=?', [id]);
    await db.execute(
      'UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE email IN (?,?) AND consumed_at IS NULL',
      [user.email, email],
    );
    if (remove) {
      await db.execute('DELETE FROM staff_credentials WHERE user_id=?', [id]);
      await db.execute('DELETE FROM admin_mfa WHERE user_id=?', [id]);
    }
    await audit(db, actor, remove ? 'admin.removed' : 'admin.email_changed', id, {
      previous: user.email,
      ...(remove ? {} : { email }),
    });
  });
}
