import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Pool } from 'mysql2/promise';
import { rows, transaction, HttpError } from './sql.js';
import { audit, limit } from './security.js';
import { normalizePhone } from './contacts.js';

import { enqueue } from './deliveries.js';
import { invoiceSchema, issueLocked, readyEmail } from './issuance.js';
import { localAdminAllowed } from './local-admin.js';

const reason = z.string().trim().min(3).max(255);
const manual = z
  .object({
    email: z.email().max(254),
    campaignId: z.uuid(),
    reference: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{3,48}$/),
    reason,
  })
  .strict();
async function paidInvoice(db: import('mysql2/promise').PoolConnection, number: string, email: string) {
  const [record] = await rows(db, 'SELECT * FROM invoice_requests WHERE invoice_number=? FOR UPDATE', [
    number,
  ]);
  if (!record)
    throw new HttpError(
      422,
      'payment_unknown',
      'No signed Upmind payment found. Check the invoice number or wait for payment confirmation.',
    );
  if (
    record.state === 'issued' ||
    (await rows(db, 'SELECT id FROM vouchers WHERE request_id=?', [record.id])).length
  )
    throw new HttpError(
      409,
      'invoice_used',
      'A voucher was already issued for this invoice. Use another paid invoice.',
    );
  if (
    record.state !== 'pending_review' ||
    record.eligibility !== 'upstream_attested' ||
    !['no_auto_campaign', 'staff_review'].includes(record.reason)
  )
    throw new HttpError(409, 'not_eligible', 'This invoice is not eligible for issuance.');
  if (record.email_key !== email)
    throw new HttpError(409, 'email_mismatch', 'Invoice and customer email do not match.');
  return record;
}
async function customInvoiceRecord(
  db: import('mysql2/promise').PoolConnection,
  number: string,
  email: string,
) {
  const reference = `SPECIAL:${number.toUpperCase()}`;
  const [upmind] = await rows(
    db,
    'SELECT id FROM invoice_requests WHERE UPPER(invoice_number) IN (?,?) LIMIT 1',
    [number.toUpperCase(), `CUSTOM:${number.toUpperCase()}`],
  );
  if (upmind)
    throw new HttpError(
      409,
      'invoice_exists',
      'This invoice number is already recorded. Use a different custom number.',
    );
  const id = randomUUID();
  await db.execute(
    `INSERT INTO invoice_requests(id,invoice_number,signed_email,email_key,phone_unverified,customer_name,eligibility)
  VALUES (?,?,?,?,'','','review') ON DUPLICATE KEY UPDATE id=id`,
    [id, reference, email, email],
  );
  const [record] = await rows(db, 'SELECT * FROM invoice_requests WHERE invoice_number=? FOR UPDATE', [
    reference,
  ]);
  if (record.id !== id)
    throw new HttpError(409, 'invoice_used', 'This custom invoice number has already been used.');
  return record;
}
export function voucherAdmin(pool: Pool) {
  const router = Router();
  router.get('/issue-options', async (_req, res) => {
    res.json(
      await rows(
        pool,
        `SELECT id,name,face_poisha,validity_days FROM campaigns c
   WHERE state IN ('active','scheduled') AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3)
   AND EXISTS(SELECT 1 FROM campaign_outlets co JOIN outlets o ON o.id=co.outlet_id WHERE co.campaign_id=c.id AND o.active=1)
   ORDER BY name`,
      ),
    );
  });
  router.post(['/customers', '/vouchers', '/vouchers/:id/action'], async (_req, res, next) => {
    const age = Date.now() - new Date(res.locals.user.authenticated_at).getTime();
    if (!Number.isFinite(age) || age > 900000)
      throw new HttpError(403, 'reauthenticate', 'Sign in again before changing vouchers.');
    await limit(pool, `voucher-admin:${res.locals.user.id}`, 60, 3600);
    next();
  });
  router.post('/customers/check-invoice', async (req, res) => {
    const { email, invoiceNumber } = z
      .object({ email: z.email().max(254).toLowerCase(), invoiceNumber: invoiceSchema.shape.invoiceNumber })
      .parse(req.body);
    await transaction(pool, (db) => paidInvoice(db, invoiceNumber, email));
    res.json({ message: 'Upmind payment recorded for this customer. No voucher issued yet.' });
  });
  router.post('/customers', async (req, res) => {
    const input = z
      .object({
        email: z.email().max(254).toLowerCase(),
        name: z.string().trim().max(120).default(''),
        phone: z.string().max(30).transform(normalizePhone),
        invoiceNumber: invoiceSchema.shape.invoiceNumber,
        exceptionReason: reason.optional(),
        customInvoice: z.boolean().default(false),
        campaignId: z.uuid(),
        sendSms: z.boolean().default(true),
        confirmed: z.literal(true),
      })
      .strict()
      .parse(req.body);
    const result = await transaction(
      pool,
      async (db) => {
        const { email, phone, campaignId, customInvoice } = input;
        if (customInvoice) {
          if (!res.locals.user.staffAccess)
            throw new HttpError(
              403,
              'staff_only',
              'Sign in with an administrator password to issue an exception.',
            );
          if (!input.exceptionReason || input.invoiceNumber.length > 57)
            throw new HttpError(
              422,
              'invalid_exception',
              'Enter a reason and a custom number of up to 57 characters.',
            );
        }
        const record = customInvoice
          ? await customInvoiceRecord(db, input.invoiceNumber, email)
          : await paidInvoice(db, input.invoiceNumber, email);
        const invoiceNumber = record.invoice_number;
        await db.execute('UPDATE invoice_requests SET phone_unverified=?,customer_name=? WHERE id=?', [
          phone,
          input.name || record.customer_name,
          record.id,
        ]);
        await db.execute(
          "INSERT INTO users(id,email,name,role) VALUES (?,?,?,'customer') ON DUPLICATE KEY UPDATE id=id",
          [randomUUID(), email, input.name || 'Customer'],
        );
        const [user] = await rows(db, 'SELECT id,role FROM users WHERE email=? FOR UPDATE', [email]);
        if (user.role !== 'customer')
          throw new HttpError(409, 'role_conflict', 'This email belongs to a staff or partner account.');
        const conflicts = await rows(
          db,
          "SELECT id FROM contacts WHERE kind='phone' AND ((value=? AND user_id<>?) OR (user_id=? AND value<>?)) LIMIT 1",
          [phone, user.id, user.id, phone],
        );
        if (conflicts.length)
          throw new HttpError(409, 'phone_conflict', 'Check the verified customer phone number.');
        const voucher = await issueLocked(db, record, campaignId);
        if (!voucher)
          throw new HttpError(409, 'unavailable', 'Choose an active campaign with an open branch.');
        const [issued] = await rows(db, 'SELECT code FROM vouchers WHERE id=?', [voucher.id]);
        const externalEmail = await enqueue(
          db,
          `manual-email:${voucher.id}`,
          'email',
          readyEmail(email, invoiceNumber, issued.code, voucher.offer, voucher.expires_at),
        );
        const emailDelivery = externalEmail ? 'Queued for SMTP' : 'Queued for local inbox';
        let delivery = 'SMS not requested';
        if (input.sendSms) {
          const expiry = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka' }).format(
            voucher.expires_at,
          );
          const url = `${(process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '')}/dashboard`;
          const externalSms = await enqueue(db, `manual-voucher:${voucher.id}`, 'sms', {
            template: 'manual_voucher',
            to: phone,
            message: `Hosting.com invoice ${invoiceNumber} | Voucher ${issued.code} | Expires ${expiry} | ${url}`,
          });
          delivery = externalSms ? 'Queued for BulkSMSBD' : 'Queued for local inbox';
        }
        await audit(db, res.locals.user.id, 'customer.voucher_issued', voucher.id, {
          invoiceNumber,
          campaignId,
          sendSms: input.sendSms,
          eligibilityConfirmed: !customInvoice,
          customInvoice,
          ...(customInvoice ? { reason: input.exceptionReason } : {}),
        });
        return { invoiceNumber, code: issued.code, emailDelivery, delivery, expires: voucher.expires_at };
      },
      'read committed',
    );
    res.status(201).json(result);
  });
  router.post('/vouchers', async (req, res) => {
    const input = manual.parse(req.body);
    // Colon is outside the Upmind invoice alphabet. Manual grants cannot collide with signed invoices.
    const reference = `TEST:${input.reference.toUpperCase()}`;
    const result = await transaction(
      pool,
      async (db) => {
        const [customer] = await rows(db, "SELECT name,email FROM users WHERE email=? AND role='customer'", [
          input.email.toLowerCase(),
        ]);
        if (!customer) throw new HttpError(422, 'unknown_customer', 'Choose an existing customer email.');
        const id = randomUUID();
        await db.execute(
          `INSERT INTO invoice_requests(id,invoice_number,signed_email,email_key,phone_unverified,customer_name,eligibility)
    VALUES (?,?,?,?,'',?,'review') ON DUPLICATE KEY UPDATE id=id`,
          [id, reference, customer.email, customer.email, customer.name],
        );
        const [record] = await rows(db, 'SELECT * FROM invoice_requests WHERE invoice_number=? FOR UPDATE', [
          reference,
        ]);
        if (record.id !== id) {
          const [prior] = await rows(
            db,
            "SELECT id,campaign_id FROM vouchers WHERE request_id=? AND source='manual' LOCK IN SHARE MODE",
            [record.id],
          );
          if (!prior || record.email_key !== customer.email || prior.campaign_id !== input.campaignId)
            throw new HttpError(409, 'reference_used', 'This grant reference is already in use.');
          return { id: prior.id, message: 'This voucher was already issued. No duplicate created.' };
        }
        const voucher = await issueLocked(db, record, input.campaignId);
        if (!voucher)
          throw new HttpError(409, 'unavailable', 'Choose an active campaign with an open branch.');
        await audit(db, res.locals.user.id, 'voucher.issued', voucher.id, {
          reference,
          reason: input.reason,
        });
        return { id: voucher.id, message: `Test voucher issued to ${customer.email}.` };
      },
      'read committed',
    );
    res.json(result);
  });
  router.post('/vouchers/:id/action', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({ action: z.enum(['revoke', 'expire']), reason })
      .strict()
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [item] = await rows(
        db,
        "SELECT id FROM vouchers WHERE id=? AND state='available' AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE",
        [id],
      );
      if (!item) throw new HttpError(409, 'unavailable', 'Only unused, unexpired vouchers can be changed.');
      const state = body.action === 'expire' ? 'expired' : 'revoked';
      await db.execute('UPDATE vouchers SET state=? WHERE id=?', [state, id]);
      await audit(db, res.locals.user.id, `voucher.${state}`, id, { reason: body.reason });
    });
    res.json({ message: `Voucher ${body.action === 'expire' ? 'expired' : 'revoked'}.` });
  });
  router.get('/inbox', async (req, res) => {
    if (!localAdminAllowed(req) || res.locals.user.auth_channel !== 'local_admin')
      throw new HttpError(403, 'local_only', 'Use the local demo administrator.');
    const { page, q } = z
      .object({ page: z.coerce.number().int().min(1).max(100000), q: z.string().trim().max(150) })
      .parse(req.query);
    const source = ` FROM delivery_outbox WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',kind,JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.invoiceNumber')))))>0`;
    const [count] = await rows(pool, `SELECT COUNT(*) total${source}`, [q]);
    const items = await rows(
      pool,
      `SELECT id,kind,state,payload,COALESCE(queued_at,next_run) AS created_at${source} ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET ${(page - 1) * 10}`,
      [q],
    );
    res.json({
      total: Number(count.total),
      items: items.map(({ payload, ...row }) => ({
        ...row,
        recipient: payload.to ?? payload.invoiceNumber,
        template: payload.template ?? payload.event,
        message:
          row.kind === 'upmind'
            ? JSON.stringify(
                {
                  event: payload.event,
                  invoiceNumber: payload.invoiceNumber,
                  voucher: payload.voucher,
                  redemption: payload.redemption,
                },
                null,
                2,
              )
            : (payload.message ?? (payload.code ? `Test verification code ${payload.code}` : '')),
      })),
    });
  });
  return router;
}
