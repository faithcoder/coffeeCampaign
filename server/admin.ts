import { addStaff, owner, resetStaff, changeStaff } from './staff.js';
import { voucherAdmin } from './voucher-admin.js';
import { overview } from './overview.js';
import { templateRouter } from './templates.js';
import { settingsRouter } from './settings.js';
import { paymentRouter } from './payments.js';
import { deliveryAdminRouter } from './delivery-admin.js';
import { campaignRouter } from './campaigns.js';
import { partnerAdminRouter } from './partner-admin.js';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { rows, transaction, HttpError } from './sql.js';
import { audit, limit } from './security.js';
import { readConfig } from './config.js';
import { issueLocked } from './issuance.js';
export function adminRouter(pool: Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    if (res.locals.user.role !== 'admin')
      throw new HttpError(403, 'forbidden', 'Administrator access required.');
    next();
  });
  router.use(voucherAdmin(pool));
  router.use(templateRouter(pool));
  router.use(settingsRouter(pool));
  router.use(paymentRouter(pool));
  router.use(deliveryAdminRouter(pool));
  router.use(partnerAdminRouter(pool));
  router.use(campaignRouter(pool));
  const tables: Record<string, string> = {
    vouchers: 'vouchers',
    campaigns: 'campaigns',
    requests: 'invoice_requests',
    customers: 'users',
    partners: 'partners',
    redemptions: 'redemptions',
    receipts: 'receipts',
    payouts: 'payout_batches',
    deliveries: 'delivery_outbox',
    audit: 'audit_events',
  };
  router.use('/users', async (req, res, next) => {
    const actor = res.locals.user;
    if (!actor.staffAccess)
      throw new HttpError(403, 'staff_only', 'Sign in with your administrator password.');
    if (req.method === 'POST') {
      if (!(Date.now() - new Date(actor.authenticated_at).getTime() < 900000))
        throw new HttpError(403, 'expired', 'Sign in again before managing users.');
      await limit(pool, `staff-management:${actor.id}`, 30, 3600);
    }
    next();
  });
  router.get('/users', async (_req, res) => {
    const items = await rows(
      pool,
      "SELECT u.id,u.email,u.created_at,c.user_id IS NOT NULL AS has_password FROM users u LEFT JOIN staff_credentials c ON c.user_id=u.id WHERE u.role='admin' AND u.email NOT LIKE 'removed:%' ORDER BY u.created_at DESC",
    );
    res.json(
      items.map((u) => ({
        ...u,
        owner: u.email === owner,
        canManage: u.email !== owner && u.id !== res.locals.user.id,
        canReset: !!u.has_password && (u.email !== owner || res.locals.user.superUser),
      })),
    );
  });
  router.post('/users/:id/manage', async (req, res) => {
    await changeStaff(pool, z.uuid().parse(req.params.id), res.locals.user.id, req.body);
    res.json({ updated: true });
  });
  router.post('/users/:id/password', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await resetStaff(pool, id, req.body, res.locals.user);
    res.json({ signedOut: id === res.locals.user.id });
  });
  router.post('/users', async (req, res) => {
    const actor = res.locals.user;
    await addStaff(pool, req.body, actor.id);
    res.status(201).json({ created: true });
  });
  router.get('/integrations', async (_req, res) => {
    const events = await rows(
      pool,
      "SELECT id,created_at,detail FROM audit_events WHERE action='upmind.request' ORDER BY created_at DESC,id DESC LIMIT 30",
    );
    res.json({
      configured: !!process.env.TEST_SIGNING_SECRET,
      voucherEmailOwner: readConfig().voucherEmailOwner,
      events,
    });
  });
  router.get('/dashboard', async (req, res) => {
    const range = z.enum(['24', '168', '720']).default('24').parse(req.query.hours);
    res.json(await overview(pool, Number(range)));
  });
  router.get('/overview', async (_req, res) =>
    res.json({
      vouchers: (await rows(pool, 'SELECT COUNT(*) AS total FROM vouchers'))[0].total,
      redemptions: (
        await rows(
          pool,
          'SELECT COUNT(*) AS total,COALESCE(SUM(discount_poisha),0) AS payable FROM redemptions',
        )
      )[0],
      pendingReceipts: (
        await rows(pool, "SELECT COUNT(*) AS total FROM receipts WHERE status='submitted'")
      )[0].total,
    }),
  );
  router.get('/list/:section', async (req, res) => {
    const table = tables[String(req.params.section)];
    if (!table) throw new HttpError(404, 'not_found', 'Section not found.');
    // Allowlisted identifiers only. Delivery content is deliberately excluded from browser responses.
    const lists: Record<string, string> = {
      payout_batches: `SELECT b.*,p.name AS partner,DATE_FORMAT(pr.transfer_date,'%Y-%m-%d') AS transfer_date,COUNT(i.redemption_id) AS allocated_rows,
    COALESCE(SUM(i.amount_poisha),0)/100 AS allocated_bdt
    FROM payout_batches b JOIN partners p ON p.id=b.partner_id
    LEFT JOIN payment_proofs pr ON pr.batch_id=b.id LEFT JOIN payout_items i ON i.batch_id=b.id GROUP BY b.id,p.name,pr.transfer_date`,
      receipts: `SELECT rc.id,rc.redemption_id,rc.status,rc.review_reason,rc.created_at,
    r.reference,v.face_poisha/100 AS face_bdt,r.bill_poisha/100 AS bill_bdt,r.discount_poisha/100 AS discount_bdt,r.due_poisha/100 AS customer_paid_bdt,
    p.name AS partner,o.name AS branch FROM receipts rc JOIN redemptions r ON r.id=rc.redemption_id JOIN vouchers v ON v.id=r.voucher_id
    JOIN partners p ON p.id=r.partner_id JOIN outlets o ON o.id=r.outlet_id`,
      vouchers: `SELECT v.id,v.code,v.offer,v.percent_bps,v.source,v.face_poisha,v.created_at,v.expires_at,v.terms,c.name AS campaign,
    u.email,u.name,ir.invoice_number,IF(v.state='available' AND v.expires_at<=UTC_TIMESTAMP(3),'expired',v.state) AS state
    FROM vouchers v JOIN users u ON u.id=v.user_id JOIN campaigns c ON c.id=v.campaign_id JOIN invoice_requests ir ON ir.id=v.request_id`,
      users:
        "SELECT u.id,u.name,u.email,u.created_at,(SELECT r.phone_unverified FROM invoice_requests r WHERE r.email_key=u.email AND r.phone_unverified<>'' ORDER BY r.created_at DESC LIMIT 1) phone,COUNT(v.id) vouchers FROM users u LEFT JOIN vouchers v ON v.user_id=u.id WHERE u.role='customer' GROUP BY u.id",
      campaigns:
        'SELECT id,name,offer,state,percent_bps,face_poisha,starts_at,ends_at,validity_days FROM campaigns',
      invoice_requests:
        'SELECT id,invoice_number,customer_name,email_key,state,reason,created_at FROM invoice_requests',
      partners:
        'SELECT p.id,p.name,p.created_at,COUNT(o.id) branches,COALESCE(SUM(o.active),0) active FROM partners p LEFT JOIN outlets o ON p.id=o.partner_id AND o.archived=0 WHERE p.archived=0 GROUP BY p.id',
      audit_events:
        'SELECT a.id,a.action,a.entity_id,a.created_at,a.detail,u.name actor FROM audit_events a LEFT JOIN users u ON a.actor_id=u.id',
      delivery_outbox: 'SELECT id,delivery_key,kind,state,attempts,next_run,last_error FROM delivery_outbox',
      redemptions: 'SELECT id,reference,bill_poisha,discount_poisha,created_at FROM redemptions',
    };
    if (!Object.hasOwn(lists, table)) throw new HttpError(404, 'not_found', 'Section not found.');
    const fields: Record<string, string[]> = {
      vouchers: ['email', 'name', 'invoice_number', 'code', 'campaign'],
      campaigns: ['name', 'offer'],
      users: ['email', 'name', 'phone'],
      partners: ['name'],
      invoice_requests: ['invoice_number', 'customer_name', 'email_key', 'reason'],
      receipts: ['reference', 'branch', 'partner'],
      payout_batches: ['partner', 'external_reference', 'method'],
      audit_events: ['actor', 'action', 'entity_id'],
    };
    const priority: Record<string, string> = {
      vouchers: "(state='available') DESC,",
      payout_batches: "FIELD(state,'reserved','approved','paid','cancelled'),",
      receipts: "(status='submitted') DESC,",
      campaigns: "(state='active') DESC,",
      invoice_requests: "(state='pending_review') DESC,",
    };
    const order = ` ORDER BY ${priority[table] ?? ''}created_at DESC,id DESC`;
    if (!req.query.page)
      return res.json(await rows(pool, `SELECT * FROM (${lists[table]}) entries${order} LIMIT 200`));
    const { page, q, status } = z
      .object({
        page: z.coerce.number().int().min(1).max(1000000),
        q: z.string().trim().max(150).default(''),
        status: z.string().max(32).default(''),
      })
      .parse(req.query);
    const where: string[] = [],
      args: string[] = [];
    if (q) {
      const searchable = ['id', ...(fields[table] ?? [])];
      where.push(`(${searchable.map((key) => `LOCATE(LOWER(?),LOWER(${key}))>0`).join(' OR ')})`);
      args.push(...searchable.map(() => q));
    }
    if (status && priority[table]) {
      where.push(`${table === 'receipts' ? 'status' : 'state'}=?`);
      args.push(status);
    }
    const source = ` FROM (${lists[table]}) entries${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
    const [count] = await rows(pool, `SELECT COUNT(*) total${source}`, args);
    const total = Number(count.total);
    const current = Math.min(page, Math.max(1, Math.ceil(total / 10)));
    const items = await rows(pool, `SELECT *${source}${order} LIMIT 10 OFFSET ${(current - 1) * 10}`, args);
    res.json({ items, total, current });
  });
  router.post('/customers/:id/name', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const input = z
      .object({
        name: z.string().trim().min(1).max(120),
        previous: z.string().max(120),
        reason: z.string().trim().min(3).max(255),
      })
      .strict()
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [user] = await rows(db, "SELECT name FROM users WHERE role='customer' AND id=? FOR UPDATE", [id]);
      if (!user || user.name !== input.previous)
        throw new HttpError(409, 'changed', 'This customer changed. Reload before saving.');
      await db.execute('UPDATE users SET name=? WHERE id=?', [input.name, id]);
      await audit(db, res.locals.user.id, 'customer.renamed', id, { reason: input.reason });
    });
    res.json({ message: 'Customer name saved.' });
  });
  router.post('/requests/:id/decision', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({ decision: z.enum(['approve', 'reject']), reason: z.string().min(3).max(255) })
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [request] = await rows(db, 'SELECT * FROM invoice_requests WHERE id=? FOR UPDATE', [id]);
      if (!request || request.state !== 'pending_review')
        throw new HttpError(409, 'invalid_state', 'Request is no longer pending.');
      if (body.decision === 'approve') {
        if (!(await issueLocked(db, request)))
          throw new HttpError(409, 'no_auto_campaign', 'An active automatic campaign is required.');
      } else
        await db.execute("UPDATE invoice_requests SET state='rejected',reason=? WHERE id=?", [
          body.reason,
          id,
        ]);
      await audit(db, res.locals.user.id, `request.${body.decision}`, id, { reason: body.reason });
    });
    res.json({
      status: body.decision,
      message:
        body.decision === 'reject'
          ? 'Request rejected.'
          : readConfig().voucherEmailOwner === 'app'
            ? 'Voucher issued. Email queued for the Test Inbox.'
            : 'Arrange Upmind replay so it sends the ready email once.',
    });
  });
  router.get('/receipts/:id/image', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [receipt] = await rows(pool, 'SELECT filename FROM receipts WHERE id=?', [id]);
    if (!receipt) throw new HttpError(404, 'not_found', 'Receipt not found.');
    const { readConfig } = await import('./config.js');
    const { default: path } = await import('node:path');
    res.type('image/jpeg').sendFile(path.join(readConfig().storage, 'receipts', receipt.filename));
  });
  router.post('/receipts/:id/review', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({
        status: z.enum(['approved', 'disputed', 'rejected', 'resubmission_required']),
        reason: z.string().trim().min(3).max(500),
      })
      .parse(req.body);
    await transaction(
      pool,
      async (db) => {
        const [receipt] = await rows(db, 'SELECT redemption_id FROM receipts WHERE id=?', [id]);
        if (!receipt) throw new HttpError(404, 'not_found', 'Receipt not found.');
        const [entry] = await rows(db, 'SELECT * FROM settlement_entries WHERE redemption_id=? FOR UPDATE', [
          receipt.redemption_id,
        ]);
        const [latest] = await rows(
          db,
          'SELECT id,status FROM receipts WHERE redemption_id=? ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',
          [receipt.redemption_id],
        );
        if (!entry || latest?.id !== id || latest.status !== 'submitted')
          throw new HttpError(409, 'already_reviewed', 'Only the latest submitted receipt can be reviewed.');
        const [allocated] = await rows(db, 'SELECT * FROM payout_items WHERE redemption_id=?', [
          receipt.redemption_id,
        ]);
        if (allocated)
          throw new HttpError(
            409,
            'already_allocated',
            'Resolve the payout reservation before changing receipt approval.',
          );
        await db.execute('UPDATE receipts SET status=?,review_reason=? WHERE id=?', [
          body.status,
          body.reason,
          id,
        ]);
        await db.execute('UPDATE settlement_entries SET receipt_approved=? WHERE id=?', [
          body.status === 'approved',
          entry.id,
        ]);
        await audit(db, res.locals.user.id, 'receipt.review', id, body);
      },
      'read committed',
    );
    res.json({ status: body.status });
  });
  router.get('/payout-eligible', async (_req, res) =>
    res.json(
      await rows(
        pool,
        "SELECT r.id,r.reference,DATE_FORMAT(DATE_ADD(r.created_at,INTERVAL 6 HOUR),'%Y-%m-%d') AS visit_date,r.partner_id,p.name AS partner,r.bill_poisha,r.due_poisha,s.payable_poisha FROM settlement_entries s JOIN redemptions r ON r.id=s.redemption_id JOIN partners p ON p.id=r.partner_id LEFT JOIN payout_items i ON i.redemption_id=r.id WHERE s.receipt_approved=TRUE AND i.redemption_id IS NULL",
      ),
    ),
  );
  router.post('/payouts', async (req, res) => {
    const body = z
      .object({ partnerId: z.uuid(), redemptionIds: z.array(z.uuid()).min(1).max(200) })
      .parse(req.body);
    const ids = [...new Set(body.redemptionIds)].sort();
    const batch = randomUUID();
    await transaction(pool, async (db) => {
      await db.execute('INSERT INTO payout_batches (id,partner_id) VALUES (?,?)', [batch, body.partnerId]);
      for (const id of ids) {
        const [entry] = await rows(
          db,
          'SELECT s.* FROM settlement_entries s JOIN redemptions r ON r.id=s.redemption_id WHERE s.redemption_id=? AND r.partner_id=? FOR UPDATE',
          [id, body.partnerId],
        );
        if (!entry?.receipt_approved)
          throw new HttpError(
            409,
            'receipt_required',
            'All rows must belong to the partner and have approved receipts.',
          );
        const [allocated] = await rows(db, 'SELECT redemption_id FROM payout_items WHERE redemption_id=?', [
          id,
        ]);
        if (allocated) throw new HttpError(409, 'already_allocated', 'A row is already reserved.');
        await db.execute('INSERT INTO payout_items (redemption_id,batch_id,amount_poisha) VALUES (?,?,?)', [
          id,
          batch,
          entry.payable_poisha,
        ]);
      }
      await audit(db, res.locals.user.id, 'payout.reserved', batch, { redemptionIds: ids });
    });
    res.status(201).json({ id: batch });
  });
  router.post('/payouts/:id/action', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({ action: z.enum(['approve', 'cancel']), reason: z.string().trim().min(3).max(255) })
      .strict()
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [batch] = await rows(db, 'SELECT * FROM payout_batches WHERE id=? FOR UPDATE', [id]);
      if (!batch) throw new HttpError(404, 'not_found', 'Batch not found.');
      if (body.action === 'approve') {
        if (batch.state !== 'reserved')
          throw new HttpError(409, 'invalid_state', 'Only reserved batches may be approved.');
        await db.execute("UPDATE payout_batches SET state='approved' WHERE id=?", [id]);
      } else if (body.action === 'cancel') {
        if (!['reserved', 'approved'].includes(batch.state))
          throw new HttpError(409, 'invalid_state', 'Paid batches cannot be cancelled.');
        const items = await rows(
          db,
          'SELECT redemption_id FROM payout_items WHERE batch_id=? ORDER BY redemption_id',
          [id],
        );
        for (const item of items)
          await rows(db, 'SELECT id FROM settlement_entries WHERE redemption_id=? FOR UPDATE', [
            item.redemption_id,
          ]);
        await db.execute('DELETE FROM payout_items WHERE batch_id=?', [id]);
        await db.execute("UPDATE payout_batches SET state='cancelled' WHERE id=?", [id]);
      }
      await audit(db, res.locals.user.id, `payout.${body.action}`, id, body);
    });
    res.json({ status: 'recorded', mode: 'test' });
  });
  return router;
}
