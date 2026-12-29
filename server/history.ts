import { posCodeSql } from './pos-code.js';
import { Router } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { rows, HttpError } from './sql.js';
import { audit } from './security.js';
const term = z.string().trim().min(1).max(120).optional();
const amount = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,2})?$/)
  .transform((s) => Math.round(Number(s) * 100))
  .optional();
const sortFields = {
  date: 'r.created_at',
  bill: 'r.bill_poisha',
  discount: 'r.discount_poisha',
  partner: 'p.name',
} as const;
const filters = z.object({
  sort: z.enum(['date', 'bill', 'discount', 'partner']).default('date'),
  direction: z.enum(['asc', 'desc']).default('desc'),
  size: z.enum(['10', '20', '50']).default('20'),
  partner: term,
  branch: term,
  campaign: term,
  minBill: amount,
  maxBill: amount,
  page: z.coerce.number().int().min(1).max(100000).default(1),
  search: z.string().trim().max(254).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  billBand: z.enum(['all', 'below500', 'equal500', 'above500']).default('all'),
  receipt: z
    .enum(['all', 'missing', 'submitted', 'approved', 'disputed', 'rejected', 'resubmission_required'])
    .default('all'),
  payout: z.enum(['all', 'unallocated', 'reserved', 'approved', 'paid']).default('all'),
});
export function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}
function query(actor: { id: string; role: string }, raw: unknown) {
  const input = filters.parse(raw),
    conditions: string[] = [],
    args: import('mysql2').ExecuteValues[] = [];
  if (actor.role === 'partner') {
    conditions.push('EXISTS(SELECT 1 FROM memberships m WHERE m.outlet_id=r.outlet_id AND m.user_id=?)');
    args.push(actor.id);
  } else if (actor.role !== 'admin') {
    conditions.push('r.user_id=?');
    args.push(actor.id);
  }
  const admin = actor.role === 'admin';
  if (input.search) {
    if (/^HC-…[a-f0-9]{8}$/i.test(input.search)) {
      conditions.push('RIGHT(r.reference,8)=?');
      args.push(input.search.slice(-8).toUpperCase());
    } else {
      const fields = [
        posCodeSql,
        'r.reference',
        'CONVERT(ir.invoice_number USING utf8mb4)',
        'o.name',
        'p.name',
        ...(actor.role === 'partner'
          ? ['ir.customer_name', 'ir.email_key', 'ir.phone_unverified', 'c.name']
          : []),
        ...(admin
          ? ['customer.name', 'customer.email', 'v.code', 'ir.phone_unverified', 'contact.value']
          : []),
      ];
      conditions.push(`(${fields.map((name) => `LOCATE(LOWER(?),LOWER(${name}))>0`).join(' OR ')})`);
      const term = input.search;
      args.push(...fields.map(() => term));
    }
  }
  for (const [column, value] of [
    ['p.name', input.partner],
    ['o.name', input.branch],
    ['c.name', input.campaign],
  ]) {
    if (value) {
      conditions.push(`LOCATE(?,${column})>0`);
      args.push(value);
    }
  }
  if (input.minBill !== undefined) {
    conditions.push('r.bill_poisha>=?');
    args.push(input.minBill);
  }
  if (input.maxBill !== undefined) {
    conditions.push('r.bill_poisha<=?');
    args.push(input.maxBill);
  }
  if (input.minBill !== undefined && input.maxBill !== undefined && input.minBill > input.maxBill)
    throw new HttpError(422, 'invalid_range', 'Minimum bill exceeds maximum bill.');
  if (input.from) {
    conditions.push('r.created_at>=?');
    args.push(new Date(`${input.from}T00:00:00+06:00`));
  }
  if (input.to) {
    conditions.push('r.created_at<?');
    args.push(new Date(new Date(`${input.to}T00:00:00+06:00`).getTime() + 86400000));
  }
  if (input.from && input.to && input.from > input.to)
    throw new HttpError(422, 'invalid_dates', 'Start date must not follow end date.');
  if (input.billBand !== 'all')
    conditions.push(
      `r.bill_poisha ${input.billBand === 'below500' ? '<' : input.billBand === 'equal500' ? '=' : '>'} 50000`,
    );
  if (input.receipt === 'missing')
    conditions.push('NOT EXISTS(SELECT 1 FROM receipts rc WHERE rc.redemption_id=r.id)');
  else if (input.receipt !== 'all') {
    conditions.push(
      '(SELECT rc.status FROM receipts rc WHERE rc.redemption_id=r.id ORDER BY rc.created_at DESC,rc.id DESC LIMIT 1)=?',
    );
    args.push(input.receipt);
  }
  if (input.payout === 'unallocated') conditions.push('pi.redemption_id IS NULL');
  else if (input.payout !== 'all') {
    conditions.push('pb.state=?');
    args.push(input.payout);
  }
  const from = `FROM redemptions r ${admin ? "JOIN users customer ON customer.id=r.user_id LEFT JOIN contacts contact ON contact.id=(SELECT ct.id FROM contacts ct WHERE ct.user_id=customer.id AND ct.kind='phone' ORDER BY ct.verified_at DESC,ct.id DESC LIMIT 1)" : ''} JOIN outlets o ON o.id=r.outlet_id JOIN partners p ON p.id=r.partner_id JOIN vouchers v ON v.id=r.voucher_id JOIN campaigns c ON c.id=v.campaign_id JOIN settlement_entries se ON se.redemption_id=r.id JOIN invoice_requests ir ON ir.id=v.request_id LEFT JOIN payout_items pi ON pi.redemption_id=r.id LEFT JOIN payout_batches pb ON pb.id=pi.batch_id
  ${
    actor.role === 'customer'
      ? ''
      : `LEFT JOIN payment_proofs proof ON proof.batch_id=pb.id
   LEFT JOIN (SELECT redemption_id,SUM(delta_poisha) AS delta FROM settlement_adjustments GROUP BY redemption_id) adj ON adj.redemption_id=r.id`
  }
  ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}`;
  const statement = actor.role === 'admin' || actor.role === 'partner';
  const extra = statement
    ? `,se.payable_poisha,COALESCE(adj.delta,0) AS adjustment_poisha,
  IF(pb.state='paid',pi.amount_poisha,0) AS paid_poisha,DATE_FORMAT(proof.transfer_date,'%Y-%m-%d') AS transfer_date`
    : '';
  const columns = `${posCodeSql} AS pos_code,r.id,c.name AS campaign_name,r.reference,r.created_at,r.bill_poisha,r.discount_poisha,r.due_poisha,r.forfeited_poisha,v.face_poisha,ir.invoice_number,o.name AS outlet_name,p.name AS partner_name,COALESCE(pb.state,'unallocated') AS payout_status,COALESCE((SELECT rc.status FROM receipts rc WHERE rc.redemption_id=r.id ORDER BY rc.created_at DESC,rc.id DESC LIMIT 1),'missing') AS receipt_status${actor.role === 'customer' ? ',v.code AS voucher_code' : ''}${extra}${
    admin
      ? `,customer.name AS customer_name,customer.email AS customer_email,v.code AS voucher_code,
 COALESCE(contact.value,ir.phone_unverified) AS customer_phone,contact.id IS NOT NULL AS verified_phone,
 (SELECT rc.id FROM receipts rc WHERE rc.redemption_id=r.id ORDER BY rc.created_at DESC,rc.id DESC LIMIT 1) receipt_id`
      : actor.role === 'partner'
        ? ",ir.customer_name,ir.email_key AS customer_email,NULLIF(ir.phone_unverified,'') AS customer_phone"
        : ''
  }`;
  const totals = `SUM(v.face_poisha) AS face,SUM(r.bill_poisha) AS bill,SUM(r.discount_poisha) AS discount,
  SUM(r.due_poisha) AS due,SUM(r.forfeited_poisha) AS forfeited${
    statement
      ? `,
  SUM(se.payable_poisha) AS payable,SUM(IF(se.receipt_approved=0,se.payable_poisha,0)) AS held,
  SUM(IF(pb.state='paid',pi.amount_poisha,0)) AS paid,SUM(COALESCE(adj.delta,0)) AS adjustment`
      : ''
  }`;
  const order = `ORDER BY ${sortFields[input.sort]} ${input.direction},r.id DESC`;
  return { input, args, from, columns, totals, statement, order };
}
export function historyRouter(pool: Pool) {
  const router = Router();
  router.get('/admin/reports', async (req, res) => {
    if (res.locals.user.role !== 'admin')
      throw new HttpError(403, 'forbidden', 'Administrator access required.');
    const q = query(res.locals.user, req.query);
    res.json(
      await rows(
        pool,
        `SELECT p.id,p.name,${q.totals} ${q.from} GROUP BY p.id,p.name ORDER BY p.name,p.id`,
        q.args,
      ),
    );
  });
  router.get('/history/:id/receipt-link', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const q = query(res.locals.user, {});
    const [item] = await rows(
      pool,
      `SELECT ${q.columns} ${q.from} ${q.args.length ? 'AND' : 'WHERE'} r.id=?`,
      [...q.args, id],
    );
    if (!item) throw new HttpError(404, 'not_found', 'This visit is unavailable for your account.');
    res.json(item);
  });
  router.get('/history', async (req, res) => {
    const q = query(res.locals.user, req.query);
    const [count] = await rows(pool, `SELECT COUNT(*) AS total,${q.totals} ${q.from}`, q.args);
    const size = Number(q.input.size);
    const items = await rows(
      pool,
      `SELECT ${q.columns} ${q.from} ${q.order} LIMIT ${size} OFFSET ${(q.input.page - 1) * size}`,
      q.args,
    );
    res.json({ items, totals: count, total: Number(count.total), page: q.input.page, pageSize: size });
  });
  router.get('/history/export', async (req, res) => {
    const q = query(res.locals.user, req.query);
    const items = await rows(pool, `SELECT ${q.columns} ${q.from} ${q.order} LIMIT 5001`, q.args);
    if (items.length > 5000)
      throw new HttpError(422, 'narrow_export', 'Narrow the filters to export at most 5,000 rows.');
    const headers = [
      'Reference',
      'Invoice',
      ...(res.locals.user.role === 'admin'
        ? ['Customer', 'Email', 'Phone', 'Phone verified', 'Voucher code']
        : []),
      'Partner',
      'Branch',
      'Redeemed UTC',
      'Face BDT',
      'Bill BDT',
      'Discount BDT',
      'Customer paid BDT',
      'Forfeited BDT',
      'Receipt',
      'Payout',
      'Campaign',
    ];
    if (q.statement)
      headers.push('Original payable BDT', 'Paid BDT', 'Adjustment BDT', 'Transfer date (Bangladesh)');
    const lines = items.map((r) => [
      r.reference,
      r.invoice_number,
      ...(res.locals.user.role === 'admin'
        ? [
            r.customer_name,
            r.customer_email,
            r.customer_phone,
            r.verified_phone ? 'Yes' : 'No',
            r.voucher_code,
          ]
        : []),
      r.partner_name,
      r.outlet_name,
      new Date(r.created_at).toISOString(),
      ...[r.face_poisha, r.bill_poisha, r.discount_poisha, r.due_poisha, r.forfeited_poisha].map((n) =>
        (Number(n) / 100).toFixed(2),
      ),
      r.receipt_status,
      r.payout_status,
      r.campaign_name,
      ...(q.statement
        ? [
            ...[r.payable_poisha, r.paid_poisha, r.adjustment_poisha].map((n) =>
              (Number(n) / 100).toFixed(2),
            ),
            r.transfer_date ?? '',
          ]
        : []),
    ]);
    await audit(pool, res.locals.user.id, 'history.exported', 'csv', {
      rows: items.length,
      filters: { ...q.input, search: undefined },
    });
    res.type('text/csv').setHeader('Content-Disposition', 'attachment; filename="voucher-history.csv"');
    res.send(`\uFEFF${[headers, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`);
  });
  return router;
}
