import path from 'node:path';
import { readConfig } from './config.js';
import { historyRouter } from './history.js';
import { outletRouter } from './outlets.js';
import { contactRouter } from './contacts.js';
import { adminRouter } from './admin.js';
import { receiptRouter } from './receipts.js';
import { Router } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { rows, HttpError } from './sql.js';
import { requireSession } from './auth.js';
import { limit, hash } from './security.js';
import { createIntent, commitRedemption } from './redemption.js';
import { posCodeSql } from './pos-code.js';
export function privateApi(pool: Pool) {
  const router = Router();
  router.use(requireSession(pool));
  router.use(contactRouter(pool));
  router.use(outletRouter(pool));
  router.use(historyRouter(pool));
  router.use(receiptRouter(pool));
  router.use('/admin', adminRouter(pool));
  router.get('/me', async (_req, res) => {
    const user = res.locals.user;
    const [invoice] =
      user.role === 'customer'
        ? await rows(
            pool,
            `SELECT r.phone_unverified FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id
   WHERE v.user_id=? AND r.phone_unverified<>'' ORDER BY v.created_at DESC,v.id DESC LIMIT 1`,
            [user.id],
          )
        : [];
    res.json({
      user: {
        staffAccess: user.staffAccess,
        superUser: res.locals.user.superUser,
        invoicePhone: invoice?.phone_unverified,
        id: res.locals.user.id,
        name: res.locals.user.name,
        email: res.locals.user.email,
        role: res.locals.user.role,
        localInbox: res.locals.user.auth_channel === 'local_admin',
      },
      csrf: res.locals.user.csrf,
      mode: 'test',
    });
  });
  router.post('/logout', async (req, res) => {
    await pool.execute('DELETE FROM sessions WHERE token_hash=?', [hash(req.cookies.campaign_test_session)]);
    res.clearCookie('campaign_test_session', { path: '/' }).json({ status: 'signed_out' });
  });
  router.get('/vouchers/:id/banner', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [item] = await rows(
      pool,
      'SELECT c.banner_file FROM vouchers v JOIN campaigns c ON c.id=v.campaign_id WHERE v.id=? AND v.user_id=?',
      [id, res.locals.user.id],
    );
    if (!item?.banner_file || !/^[a-f0-9-]{36}\.jpg$/.test(item.banner_file))
      throw new HttpError(404, 'missing', 'Banner unavailable.');
    res.type('image/jpeg').sendFile(path.join(readConfig().storage, 'banners', item.banner_file));
  });
  router.get('/vouchers', async (_req, res) => {
    const vouchers = await rows(
      pool,
      `SELECT v.*,${posCodeSql} AS pos_code,c.description,(c.banner_file IS NOT NULL) AS has_banner,r.invoice_number FROM vouchers v JOIN campaigns c ON c.id=v.campaign_id JOIN invoice_requests r ON r.id=v.request_id WHERE v.user_id=? ORDER BY v.created_at DESC`,
      [res.locals.user.id],
    );
    for (const voucher of vouchers)
      voucher.outlets = await rows(
        pool,
        `SELECT o.id,o.code,(SELECT JSON_UNQUOTE(JSON_EXTRACT(a.detail,'$.previous')) FROM audit_events a WHERE a.action='branch.short_code' AND a.entity_id=o.id ORDER BY CHAR_LENGTH(JSON_UNQUOTE(JSON_EXTRACT(a.detail,'$.previous'))) DESC LIMIT 1) legacy_code,(SELECT JSON_UNQUOTE(JSON_EXTRACT(a.detail,'$.previous')) FROM audit_events a WHERE a.action='branch.short_code' AND a.entity_id=o.id AND CHAR_LENGTH(JSON_UNQUOTE(JSON_EXTRACT(a.detail,'$.previous')))=4 LIMIT 1) numeric_code,o.name,o.address,o.opens_at,o.closes_at,o.latitude,o.longitude,p.name AS partner_name FROM voucher_outlets vo JOIN outlets o ON o.id=vo.outlet_id JOIN partners p ON p.id=o.partner_id WHERE vo.voucher_id=? AND o.active=TRUE`,
        [voucher.id],
      );
    res.json(vouchers);
  });
  router.get('/redemptions', async (_req, res) => {
    const user = res.locals.user;
    const list =
      user.role === 'partner'
        ? await rows(
            pool,
            'SELECT r.*,o.name AS outlet_name FROM redemptions r JOIN outlets o ON o.id=r.outlet_id JOIN memberships m ON m.outlet_id=r.outlet_id WHERE m.user_id=? ORDER BY r.created_at DESC',
            [user.id],
          )
        : await rows(
            pool,
            'SELECT r.*,o.name AS outlet_name FROM redemptions r JOIN outlets o ON o.id=r.outlet_id WHERE r.user_id=? ORDER BY r.created_at DESC',
            [user.id],
          );
    res.json(list);
  });
  router.get('/outlets', async (_req, res) =>
    res.json(
      await rows(
        pool,
        'SELECT o.id,o.name,o.address,o.code,p.name AS partner_name FROM outlets o JOIN memberships m ON m.outlet_id=o.id JOIN partners p ON p.id=o.partner_id WHERE m.user_id=?',
        [res.locals.user.id],
      ),
    ),
  );
  router.post('/intents', async (req, res) => {
    if (res.locals.user.role !== 'customer')
      throw new HttpError(403, 'forbidden', 'Customer account required.');
    const input = z
      .object({ voucherId: z.uuid(), outletId: z.uuid(), bill: z.string(), acknowledged: z.boolean() })
      .parse(req.body);
    await limit(pool, `intent:${res.locals.user.id}`, 10, 600);
    res
      .status(201)
      .json(
        await createIntent(
          pool,
          res.locals.user.id,
          input.voucherId,
          input.outletId,
          input.bill,
          input.acknowledged,
        ),
      );
  });
  router.get('/partner/pending', async (_req, res) => {
    const user = res.locals.user;
    if (user.role !== 'partner') throw new HttpError(403, 'forbidden', 'Partner account required.');
    const items = await rows(
      pool,
      `SELECT i.id,i.outlet_id,i.bill_poisha,i.expires_at,u.name AS customer_name,
    COALESCE(c.value,NULLIF(ir.phone_unverified,'')) AS customer_phone,c.id IS NOT NULL AS phone_verified,
    ${posCodeSql} AS pos_code,LEAST(v.face_poisha,FLOOR(i.bill_poisha*COALESCE(v.percent_bps,10000)/10000)) AS discount
   FROM memberships m JOIN outlets o ON o.id=m.outlet_id JOIN redemption_intents i ON i.outlet_id=o.id
   JOIN vouchers v ON v.id=i.voucher_id JOIN users u ON u.id=i.user_id JOIN invoice_requests ir ON ir.id=v.request_id
   LEFT JOIN contacts c ON c.id=(SELECT ct.id FROM contacts ct WHERE ct.user_id=u.id AND ct.kind='phone' AND ct.verified_at IS NOT NULL ORDER BY ct.verified_at DESC,ct.id DESC LIMIT 1)
   WHERE m.user_id=? AND o.active=1 AND v.state='available' AND i.expires_at>UTC_TIMESTAMP(3) AND v.expires_at>UTC_TIMESTAMP(3)
   ORDER BY i.expires_at,i.id`,
      [user.id],
    );
    const branches = await rows(
      pool,
      'SELECT o.id,o.name,p.name AS partner_name FROM memberships m JOIN outlets o ON o.id=m.outlet_id JOIN partners p ON p.id=o.partner_id WHERE m.user_id=? AND o.active=1 ORDER BY p.name,o.name',
      [user.id],
    );
    res.json(
      branches.map((branch) => ({ ...branch, items: items.filter((item) => item.outlet_id === branch.id) })),
    );
  });
  router.get('/intents/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const user = res.locals.user;
    const [intent] = await rows(
      pool,
      `SELECT (SELECT rd.id FROM redemptions rd WHERE rd.intent_id=i.id) AS redemption_id,i.id,i.bill_poisha,i.expires_at,o.name AS outlet_name,v.percent_bps,v.face_poisha,
   COALESCE(c.value,NULLIF(r.phone_unverified,'')) AS customer_phone,c.id IS NOT NULL AS phone_verified
   FROM redemption_intents i JOIN vouchers v ON v.id=i.voucher_id JOIN invoice_requests r ON r.id=v.request_id JOIN outlets o ON o.id=i.outlet_id
   LEFT JOIN contacts c ON c.id=(SELECT ct.id FROM contacts ct WHERE ct.user_id=i.user_id AND ct.kind='phone' AND ct.verified_at IS NOT NULL ORDER BY ct.verified_at DESC,ct.id DESC LIMIT 1)
   WHERE i.id=? AND (i.user_id=? OR EXISTS(SELECT 1 FROM memberships m WHERE m.outlet_id=i.outlet_id AND m.user_id=?))`,
      [id, user.id, user.id],
    );
    if (!intent) throw new HttpError(404, 'not_found', 'Confirmation not found.');
    res.json(intent);
  });
  router.post('/intents/:id/confirm', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({ idempotencyKey: z.uuid(), pin: z.string().min(1).optional() })
      .strict()
      .parse(req.body);
    await limit(pool, `pin:ip:${res.locals.ip}`, 15, 600);
    await limit(pool, `pin:user:${res.locals.user.id}`, 10, 600);
    const [intent] = await rows(pool, 'SELECT outlet_id FROM redemption_intents WHERE id=?', [id]);
    if (intent) await limit(pool, `pin:outlet:${intent.outlet_id}`, 30, 600);
    res.json(await commitRedemption(pool, res.locals.user, id, body.idempotencyKey, body.pin));
  });
  return router;
}
