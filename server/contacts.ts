import { enqueueMessage } from './templates.js';
import { Router } from 'express';
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { rows, transaction, HttpError } from './sql.js';
import { audit, limit, otpHash } from './security.js';

export function normalizePhone(input: string): string {
  const phone = input.replace(/[ -]/g, '');
  if (/^01[3-9]\d{8}$/.test(phone)) return `+88${phone}`;
  if (/^\+?8801[3-9]\d{8}$/.test(phone)) return `+${phone.replace(/^\+/, '')}`;
  throw new HttpError(422, 'invalid_phone', 'Enter a Bangladesh mobile number, such as 01700000000.');
}
export const otpMatches = (id: string, code: string, digest: string) =>
  /^[a-f0-9]{64}$/.test(digest) &&
  timingSafeEqual(Buffer.from(otpHash(id, code), 'hex'), Buffer.from(digest, 'hex'));

export function contactRouter(pool: Pool) {
  const router = Router();
  router.get('/contacts', async (_req, res) =>
    res.json(
      await rows(pool, 'SELECT kind,value,verified_at FROM contacts WHERE user_id=?', [res.locals.user.id]),
    ),
  );
  router.post('/contacts/phone/request', async (req, res) => {
    const user = res.locals.user;
    if (user.role === 'admin')
      throw new HttpError(403, 'email_required', 'Administrators use email and authenticator sign-in.');
    if (user.auth_channel !== 'email' || Date.now() - new Date(user.authenticated_at).getTime() > 15 * 60000)
      throw new HttpError(
        403,
        'reauthenticate',
        'Sign in again with your invoice or invitation email before adding a phone.',
      );
    const phone = normalizePhone(z.string().max(30).parse(req.body.phone));
    await limit(pool, `bind:user:${user.id}`, 3, 3600);
    await limit(pool, `bind:phone:${phone}`, 1, 60);
    await limit(pool, `bind:ip:${res.locals.ip}`, 10, 600);
    const id = randomUUID(),
      code = String(randomInt(100000, 1000000));
    await transaction(pool, async (db) => {
      const [verifiedEmail] = await rows(
        db,
        "SELECT id FROM contacts WHERE user_id=? AND kind='email' AND value=?",
        [user.id, user.email],
      );
      if (!verifiedEmail) throw new HttpError(403, 'email_required', 'Verify your account email first.');
      // The challenge is bound to the signed-in user and cannot be used to log in.
      await db.execute(
        'INSERT INTO phone_challenges (id,user_id,phone,digest,expires_at) VALUES (?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))',
        [id, user.id, phone, otpHash(id, code)],
      );
      await enqueueMessage(db, `bind:${id}`, 'sms', { to: phone, template: 'verify_phone', code });
    });
    res.json({
      challengeId: id,
      message: 'Verify the code sent to this number. Existing ownership conflicts require review.',
    });
  });
  router.post('/contacts/phone/verify', async (req, res) => {
    const body = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const user = res.locals.user;
    if (user.auth_channel !== 'email' || Date.now() - new Date(user.authenticated_at).getTime() > 15 * 60000)
      throw new HttpError(403, 'reauthenticate', 'Sign in again with email before adding a phone.');
    await limit(pool, `bind:verify:${user.id}`, 20, 600);
    const result = await transaction(pool, async (db) => {
      const [challenge] = await rows(
        db,
        'SELECT * FROM phone_challenges WHERE id=? AND user_id=? FOR UPDATE',
        [body.challengeId, user.id],
      );
      if (
        !challenge ||
        challenge.consumed_at ||
        challenge.attempts >= 5 ||
        new Date(challenge.expires_at).getTime() <= Date.now()
      )
        return 'invalid';
      await db.execute('UPDATE phone_challenges SET attempts=attempts+1 WHERE id=?', [challenge.id]);
      if (!otpMatches(challenge.id, body.code, challenge.digest)) return 'invalid';
      // Unique(kind,value) serializes competing ownership claims without overwriting another owner.
      await db.execute(
        "INSERT INTO contacts (id,user_id,kind,value,verified_at) VALUES (?,?,'phone',?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE id=id",
        [randomUUID(), user.id, challenge.phone],
      );
      const [owner] = await rows(
        db,
        "SELECT user_id FROM contacts WHERE kind='phone' AND value=? FOR UPDATE",
        [challenge.phone],
      );
      await db.execute('UPDATE phone_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE id=?', [challenge.id]);
      if (owner.user_id !== user.id) {
        await audit(db, user.id, 'contact.collision_review', challenge.id, { kind: 'phone' });
        return 'review';
      }
      await audit(db, user.id, 'contact.phone_verified', challenge.id);
      return 'verified';
    });
    if (result === 'invalid') throw new HttpError(401, 'invalid_otp', 'Invalid or expired code.');
    if (result === 'review')
      throw new HttpError(
        409,
        'contact_review_required',
        'This contact requires support review. No account ownership was changed.',
      );
    res.json({ status: 'verified' });
  });
  return router;
}
