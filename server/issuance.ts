import { randomUUID, randomInt } from 'node:crypto';
import type { Pool, PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { rows, transaction, HttpError } from './sql.js';
import { verifyInvoice } from './domain/signature.js';

import { enqueue } from './deliveries.js';
import { readConfig } from './config.js';

function loginUrl() {
  return `${(process.env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, '')}/dashboard`;
}

export function readyEmail(to: string, invoiceNumber: string, code: string, offer: string, expires: Date) {
  const expiry = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(expires);
  const url = loginUrl();
  const subject = 'Your hosting.com Coffee & Food voucher is ready';
  const message = [
    subject,
    offer,
    `Invoice: ${invoiceNumber}`,
    `Coupon code: ${code}`,
    `Valid until ${expiry} (Bangladesh time).`,
    `Sign in at ${url} with ${to}. We’ll email you a separate one-time login code.`,
    'Choose an eligible outlet or scan its QR code at the counter. You can use this voucher once.',
  ].join('\n\n');
  return { template: 'ready_voucher', to, invoiceNumber, subject, message, url };
}

export const invoiceSchema = z.object({
  invoiceNumber: z.string().regex(/^[A-Za-z0-9\-/_.#]{3,64}$/),
  email: z.email().max(254),
  phone: z
    .string()
    .transform((x) => x.replace(/[ -]/g, ''))
    .refine((x) => /^(01\d{9}|\+8801\d{9})$/.test(x)),
  validatedCode: z.string(),
  customerName: z.string().max(120).optional(),
});
export async function issueLocked(
  db: PoolConnection,
  request: import('./sql.js').SqlRow,
  campaignId?: string,
) {
  const [campaign] = await rows(
    db,
    `SELECT * FROM campaigns WHERE ${campaignId ? 'id=?' : 'auto_slot=1'}
  AND state IN ('active','scheduled') AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3) FOR UPDATE`,
    campaignId ? [campaignId] : [],
  );
  if (
    campaignId &&
    !(
      await rows(
        db,
        'SELECT o.id FROM campaign_outlets co JOIN outlets o ON o.id=co.outlet_id WHERE campaign_id=? AND o.active=1 LIMIT 1 LOCK IN SHARE MODE',
        [campaignId],
      )
    ).length
  )
    return null;
  if (!campaign) return null;
  const email = request.email_key;
  await db.execute('INSERT INTO users (id,email,name) VALUES (?,?,?) ON DUPLICATE KEY UPDATE id=id', [
    randomUUID(),
    email,
    request.customer_name || 'Customer',
  ]);
  const [user] = await rows(db, 'SELECT id FROM users WHERE email=?', [email]);
  const id = randomUUID();
  const expires = new Date(Date.now() + campaign.validity_days * 86400000);
  // Keep the existing base-36 POS renderer and its unique index for historical vouchers.
  const available = Array.from({ length: 9999 }, (_, i) => String(i + 1).padStart(4, '0'));
  let reserved: Set<string> | undefined;
  let code = '';
  while (available.length) {
    const pick = randomInt(available.length);
    const digits = available[pick];
    available[pick] = available[available.length - 1];
    available.pop();
    if (reserved?.has(digits)) continue;
    const position = parseInt(digits, 36);
    code = `HC-${digits}`;
    try {
      await db.execute(
        'INSERT INTO vouchers (id,request_id,user_id,campaign_id,code,pos_number,offer,terms,terms_version,face_poisha,expires_at,source,percent_bps,minimum_usd_cents) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [
          id,
          request.id,
          user.id,
          campaign.id,
          code,
          position,
          campaign.offer,
          campaign.terms,
          campaign.terms_version,
          campaign.face_poisha,
          expires,
          campaignId ? 'manual' : 'upmind',
          campaign.percent_bps,
          campaign.minimum_usd_cents,
        ],
      );
      break;
    } catch (e) {
      if (!(e instanceof Error && 'code' in e)) throw e;
      if (e.code !== 'ER_DUP_ENTRY' || !/(?:'|[.])(?:code|uq_voucher_pos_number)'/i.test(e.message)) throw e;
      code = '';
      if (!reserved) {
        const used = await rows(
          db,
          'SELECT code,pos_number FROM vouchers WHERE pos_number<=? OR code LIKE ?',
          [parseInt('9999', 36), 'HC-____'],
        );
        reserved = new Set(
          used.flatMap((v) => [v.code.slice(3), v.pos_number.toString(36).padStart(4, '0')]),
        );
      }
    }
  }
  if (!code) throw new HttpError(409, 'codes_full', 'All four-digit voucher codes are in use.');
  await db.execute(
    'INSERT INTO voucher_outlets (voucher_id,outlet_id) SELECT ?,outlet_id FROM campaign_outlets WHERE campaign_id=?',
    [id, campaign.id],
  );
  await db.execute("UPDATE invoice_requests SET state='issued',reason=NULL WHERE id=?", [request.id]);
  if (!campaignId && readConfig().voucherEmailOwner === 'app') {
    await enqueue(
      db,
      `voucher-ready:${id}`,
      'email',
      readyEmail(request.signed_email, request.invoice_number, code, campaign.offer, expires),
    );
  }
  return { id, offer: campaign.offer, expires_at: expires };
}
export async function issue(pool: Pool, input: unknown) {
  const secret = process.env.TEST_SIGNING_SECRET;
  if (!secret) throw new HttpError(503, 'not_configured', 'Integration is disabled.');
  if (
    !input ||
    typeof input !== 'object' ||
    !['email', 'phone', 'invoiceNumber', 'validatedCode'].every((k) => k in input)
  )
    throw new HttpError(400, 'invalid_request', 'Required fields are missing.');
  const parsed = invoiceSchema.safeParse(input);
  if (!parsed.success)
    throw new HttpError(422, 'invalid_fields', 'Check email, Bangladesh phone, invoice number and name.', [
      ...new Set(parsed.error.issues.map((issue) => String(issue.path[0]))),
    ]);
  const value = parsed.data;
  if (!verifyInvoice(value.invoiceNumber, value.email, value.validatedCode, secret))
    throw new HttpError(401, 'invalid_code', 'Invalid signature.');
  return transaction(pool, async (db) => {
    const id = randomUUID(),
      review = process.env.TEST_UPMIND_REVIEW_ONLY === 'true';
    await db.execute(
      'INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,reason) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id',
      [
        id,
        value.invoiceNumber,
        value.email,
        value.email.toLowerCase(),
        value.phone,
        value.customerName ?? '',
        review ? 'staff_review' : 'no_auto_campaign',
      ],
    );
    const [request] = await rows(db, 'SELECT * FROM invoice_requests WHERE invoice_number=? FOR UPDATE', [
      value.invoiceNumber,
    ]);
    if (request.email_key !== value.email.toLowerCase())
      throw new HttpError(409, 'invoice_used', 'Invoice is associated with another account.');
    if (request.state === 'rejected')
      return { code: 200, body: { status: 'rejected', invoiceNumber: value.invoiceNumber } };
    let voucher: import('./sql.js').SqlRow | null =
      (await rows(db, 'SELECT offer,expires_at FROM vouchers WHERE request_id=?', [request.id]))[0] ?? null;
    const existing = !!voucher;
    // An existing pending request remains pending until an administrator approves it.
    if (!review && !voucher && request.id === id) voucher = await issueLocked(db, request);
    if (!voucher)
      return {
        code: 202,
        body: {
          status: 'pending_review',
          invoiceNumber: value.invoiceNumber,
          reason: request.reason,
          message: 'Request is awaiting review.',
        },
      };
    return {
      code: existing ? 200 : 201,
      body: {
        status: existing ? 'already_issued' : 'issued',
        invoiceNumber: value.invoiceNumber,
        voucher: { offer: voucher.offer, expiresAt: new Date(voucher.expires_at).toISOString() },
        loginUrl: loginUrl(),
      },
    };
  });
}
