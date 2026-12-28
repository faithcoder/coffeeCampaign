import { businessRouter } from './business.js';
import { enqueueMessage } from './templates.js';
import { Router } from 'express';
import { randomInt, randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import QRCode from 'qrcode';
import { z } from 'zod';
import { rows, transaction, HttpError, type Database } from './sql.js';
import { audit, hashPin, limit, otpHash } from './security.js';
import { normalizePhone, otpMatches } from './contacts.js';

type Actor = { id: string; role: string; authenticated_at: Date };
const safeColumns =
  'o.id,o.partner_id,o.name,o.address,o.opens_at,o.closes_at,o.code,o.active,o.phone,o.phone_verified,o.latitude,o.longitude,o.revision,(o.pin_hash IS NOT NULL) AS pin_configured';
export async function outletAccess(db: Database, actor: Actor, id: string, lock = false) {
  if (!['partner', 'admin'].includes(actor.role))
    throw new HttpError(403, 'forbidden', 'Partner access required.');
  if (actor.role === 'partner') {
    const [member] = await rows(
      db,
      `SELECT user_id FROM memberships WHERE user_id=? AND outlet_id=?${lock ? ' LOCK IN SHARE MODE' : ''}`,
      [actor.id, id],
    );
    if (!member) throw new HttpError(404, 'not_found', 'Branch not found.');
  }
  const [outlet] = await rows(
    db,
    `SELECT * FROM outlets WHERE archived=0 AND id=?${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!outlet) throw new HttpError(404, 'not_found', 'Branch not found.');
  return outlet;
}
function recent(actor: Actor) {
  if (Date.now() - new Date(actor.authenticated_at).getTime() > 15 * 60000)
    throw new HttpError(
      403,
      'reauthenticate',
      'For security, branch PIN and SMS contact changes require signing in within the last 15 minutes. Please sign in again.',
    );
}
export function outletRouter(pool: Pool) {
  const router = Router();
  router.use(businessRouter(pool));
  router.get('/managed-outlets', async (_req, res) => {
    const actor = res.locals.user as Actor;
    if (!['partner', 'admin'].includes(actor.role))
      throw new HttpError(403, 'forbidden', 'Partner access required.');
    const sql =
      actor.role === 'admin'
        ? `SELECT ${safeColumns},p.name AS partner_name FROM outlets o JOIN partners p ON p.id=o.partner_id WHERE o.archived=0 ORDER BY p.name,o.name`
        : `SELECT ${safeColumns},m.manages_business,p.name AS partner_name FROM outlets o JOIN partners p ON p.id=o.partner_id JOIN memberships m ON m.outlet_id=o.id WHERE m.user_id=? AND o.archived=0 ORDER BY p.name,o.name`;
    res.json(await rows(pool, sql, actor.role === 'admin' ? [] : [actor.id]));
  });
  router.post('/managed-outlets/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const value = z
      .object({
        name: z.string().trim().min(1).max(120),
        address: z.string().trim().min(3).max(500),
        active: z.boolean(),
        opensAt: z.iso.time({ precision: -1 }).nullable().optional(),
        closesAt: z.iso.time({ precision: -1 }).nullable().optional(),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
        revision: z.number().int().positive(),
      })
      .parse(req.body);
    if (Boolean(value.opensAt) !== Boolean(value.closesAt))
      throw new HttpError(422, 'invalid_hours', 'Provide both opening and closing times.');
    if (
      (value.latitude === undefined) !== (value.longitude === undefined) ||
      (value.latitude === null) !== (value.longitude === null)
    )
      throw new HttpError(422, 'invalid_coordinates', 'Provide both coordinates or leave both blank.');
    await transaction(pool, async (db) => {
      const outlet = await outletAccess(db, res.locals.user, id, true);
      if (outlet.revision !== value.revision)
        throw new HttpError(409, 'revision_conflict', 'This branch changed. Reload it before saving.');
      await db.execute(
        'UPDATE outlets SET name=?,address=?,active=?,latitude=?,longitude=?,opens_at=?,closes_at=?,revision=revision+1 WHERE id=?',
        [
          value.name,
          value.address,
          value.active,
          value.latitude === undefined ? outlet.latitude : value.latitude,
          value.longitude === undefined ? outlet.longitude : value.longitude,
          value.opensAt === undefined ? outlet.opens_at : value.opensAt,
          value.closesAt === undefined ? outlet.closes_at : value.closesAt,
          id,
        ],
      );
      await audit(db, res.locals.user.id, 'outlet.updated', id, { active: value.active });
    });
    res.json({ status: 'saved' });
  });
  router.post('/managed-outlets/:id/pin', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const pin = z.string().min(1).parse(req.body.pin);
    recent(res.locals.user);
    await outletAccess(pool, res.locals.user, id);
    await limit(pool, `pin:rotation:${res.locals.user.id}`, 10, 3600);
    const encoded = hashPin(pin);
    await transaction(pool, async (db) => {
      await outletAccess(db, res.locals.user, id, true);
      await db.execute('UPDATE outlets SET pin_hash=?,revision=revision+1 WHERE id=?', [encoded, id]);
      await audit(db, res.locals.user.id, 'outlet.pin_rotated', id);
    });
    res.json({ status: 'rotated' });
  });
  router.post('/managed-outlets/:id/phone/request', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      phone = normalizePhone(z.string().max(30).parse(req.body.phone));
    recent(res.locals.user);
    await outletAccess(pool, res.locals.user, id);
    await limit(pool, `outlet-phone:branch:${id}`, 1, 60);
    await limit(pool, `outlet-phone:user:${res.locals.user.id}`, 6, 3600);
    await limit(pool, `outlet-phone:ip:${res.locals.ip}`, 20, 600);
    const challengeId = randomUUID(),
      code = String(randomInt(100000, 1000000));
    await transaction(pool, async (db) => {
      const outlet = await outletAccess(db, res.locals.user, id, true);
      const version = outlet.contact_version + 1;
      await db.execute('UPDATE outlets SET contact_version=? WHERE id=?', [version, id]);
      await db.execute(
        'INSERT INTO outlet_phone_challenges (id,outlet_id,user_id,phone,contact_version,digest,expires_at) VALUES (?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))',
        [challengeId, id, res.locals.user.id, phone, version, otpHash(challengeId, code)],
      );
      await enqueueMessage(db, `outlet-phone:${challengeId}`, 'sms', {
        to: phone,
        template: 'verify_shop_phone',
        code,
      });
    });
    res.json({
      challengeId,
      message:
        'Verify the new shop number. The current verified contact stays active until verification succeeds.',
    });
  });
  router.post('/managed-outlets/:id/phone/verify', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    recent(res.locals.user);
    await outletAccess(pool, res.locals.user, id);
    await limit(pool, `outlet-phone:verify:${res.locals.user.id}`, 20, 600);
    const success = await transaction(pool, async (db) => {
      const [challenge] = await rows(
        db,
        'SELECT * FROM outlet_phone_challenges WHERE id=? AND outlet_id=? AND user_id=? FOR UPDATE',
        [body.challengeId, id, res.locals.user.id],
      );
      if (
        !challenge ||
        challenge.consumed_at ||
        challenge.attempts >= 5 ||
        new Date(challenge.expires_at).getTime() <= Date.now()
      )
        return false;
      const outlet = await outletAccess(db, res.locals.user, id, true);
      if (outlet.contact_version !== challenge.contact_version) return false;
      await db.execute('UPDATE outlet_phone_challenges SET attempts=attempts+1 WHERE id=?', [challenge.id]);
      if (!otpMatches(challenge.id, body.code, challenge.digest)) return false;
      await db.execute('UPDATE outlets SET phone=?,phone_verified=TRUE,revision=revision+1 WHERE id=?', [
        challenge.phone,
        id,
      ]);
      await db.execute('UPDATE outlet_phone_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE id=?', [
        challenge.id,
      ]);
      await audit(db, res.locals.user.id, 'outlet.phone_verified', id);
      return true;
    });
    if (!success) throw new HttpError(401, 'invalid_otp', 'Invalid, expired or superseded code.');
    res.json({ status: 'verified' });
  });
  router.get('/managed-outlets/:id/standee', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      outlet = await outletAccess(pool, res.locals.user, id);
    const [partner] = await rows(pool, 'SELECT name FROM partners WHERE id=?', [outlet.partner_id]);
    const origin = new URL(process.env.APP_URL ?? 'http://127.0.0.1:3001');
    if (!['https:', 'http:'].includes(origin.protocol))
      throw new HttpError(503, 'not_configured', 'A valid application URL is required.');
    const url = new URL(`/r/${encodeURIComponent(outlet.code)}`, origin.origin).toString();
    res.json({
      name: outlet.name,
      partnerName: partner.name,
      address: outlet.address,
      code: outlet.code,
      active: !!outlet.active,
      url,
      qr: await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 4, width: 360 }),
    });
  });
  return router;
}
