import { posCode } from './pos-code.js';
import { enqueueMessage } from './templates.js';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { rows, transaction, HttpError } from './sql.js';
import { parseMoney, settle } from './domain/money.js';
import { audit, verifyPin } from './security.js';
import { enqueue } from './deliveries.js';
import { signInvoice } from './domain/signature.js';
export async function createIntent(
  pool: Pool,
  userId: string,
  voucherId: string,
  outletId: string,
  billText: string,
  acknowledged: boolean,
) {
  if (!acknowledged)
    throw new HttpError(422, 'acknowledgement_required', 'Confirm the invoice terms before continuing.');
  let bill: number;
  try {
    bill = parseMoney(billText);
  } catch {
    throw new HttpError(422, 'invalid_bill', 'Enter a positive bill with at most two decimal places.');
  }
  return transaction(pool, async (db) => {
    const [voucher] = await rows(
      db,
      "SELECT v.*,r.invoice_number,r.phone_unverified FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id JOIN voucher_outlets vo ON vo.voucher_id=v.id JOIN outlets o ON o.id=vo.outlet_id WHERE v.id=? AND v.user_id=? AND vo.outlet_id=? AND o.active=TRUE AND v.state='available' AND v.expires_at>UTC_TIMESTAMP(3) FOR UPDATE",
      [voucherId, userId, outletId],
    );
    if (!voucher) throw new HttpError(409, 'unavailable', 'Voucher or outlet is unavailable.');
    const [outlet] = await rows(db, 'SELECT * FROM outlets WHERE id=?', [outletId]);
    const totals = settle(bill, Number(voucher.face_poisha), voucher.percent_bps);
    if (!totals.partnerPayable)
      throw new HttpError(422, 'bill_too_small', 'This bill is too small for a one-poisha discount.');
    const acknowledgement = `${voucher.source === 'manual' && voucher.invoice_number.startsWith('TEST:') ? `Test grant ${voucher.invoice_number}.` : `I understand and agree that once this voucher is redeemed, hosting.com invoice ${voucher.invoice_number} will become non-refundable.`} I also understand that this voucher can only be used once, and any unused balance will be forfeited.`;
    const code = posCode(voucher.pos_number);
    await db.execute(
      'UPDATE redemption_intents SET expires_at=UTC_TIMESTAMP(3) WHERE voucher_id=? AND expires_at>UTC_TIMESTAMP(3)',
      [voucherId],
    );
    const id = randomUUID();
    await db.execute(
      'INSERT INTO redemption_intents (id,voucher_id,outlet_id,user_id,bill_poisha,terms_version,acknowledgement,expires_at) VALUES (?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 5 MINUTE))',
      [id, voucherId, outletId, userId, bill, voucher.terms_version, acknowledgement],
    );
    const [contact] = await rows(
      db,
      "SELECT value FROM contacts WHERE user_id=? AND kind='phone' AND verified_at IS NOT NULL ORDER BY verified_at DESC,id DESC LIMIT 1",
      [userId],
    );
    if (outlet.phone_verified) {
      const [customer] = await rows(db, 'SELECT name FROM users WHERE id=?', [userId]);

      const phone =
        contact?.value ||
        (voucher.phone_unverified ? `${voucher.phone_unverified} (unverified)` : 'phone unavailable');
      await enqueueMessage(db, `intent:${id}`, 'sms', {
        to: outlet.phone,
        template: 'shop_verification',
        name: customer?.name || 'Customer',
        phone,
        amount: (totals.partnerPayable / 100).toFixed(2),
        intentId: id,
        posCode: code,
      });
    }
    return {
      id,
      pos_code: code,
      customer_phone: contact?.value || voucher.phone_unverified || null,
      phone_verified: !!contact,
      acknowledgement,
      totals,
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      sms: outlet.phone_verified ? 'queued' : 'unavailable',
    };
  });
}
export async function commitRedemption(
  pool: Pool,
  actor: { id: string; role: string },
  intentId: string,
  key: string,
  pin?: string,
): Promise<import('./sql.js').SqlRow> {
  return transaction(pool, async (db) => {
    const [intent] = await rows(db, 'SELECT * FROM redemption_intents WHERE id=? FOR UPDATE', [intentId]);
    if (!intent) throw new HttpError(404, 'not_found', 'Intent not found.');
    if (actor.role === 'partner') {
      const [membership] = await rows(
        db,
        'SELECT 1 FROM memberships WHERE user_id=? AND outlet_id=? LOCK IN SHARE MODE',
        [actor.id, intent.outlet_id],
      );
      if (!membership) throw new HttpError(403, 'forbidden', 'Branch access denied.');
    } else if (actor.role !== 'customer' || intent.user_id !== actor.id)
      throw new HttpError(403, 'forbidden', 'Access denied.');
    const [existing] = await rows(db, 'SELECT * FROM redemptions WHERE idempotency_key=?', [key]);
    if (existing) {
      if (existing.intent_id !== intentId)
        throw new HttpError(409, 'idempotency_conflict', 'This key belongs to a different confirmation.');
      const [saved] = await rows(db, 'SELECT pos_number FROM vouchers WHERE id=?', [existing.voucher_id]);
      return { ...existing, pos_code: posCode(saved.pos_number) };
    }
    const [voucher] = await rows(db, 'SELECT * FROM vouchers WHERE id=? FOR UPDATE', [intent.voucher_id]);
    const [outlet] = await rows(
      db,
      'SELECT o.* FROM outlets o JOIN voucher_outlets vo ON vo.outlet_id=o.id WHERE o.id=? AND vo.voucher_id=? AND o.active=TRUE FOR UPDATE',
      [intent.outlet_id, voucher.id],
    );
    if (
      !outlet ||
      voucher.state !== 'available' ||
      new Date(voucher.expires_at).getTime() <= Date.now() ||
      new Date(intent.expires_at).getTime() <= Date.now() ||
      intent.terms_version !== voucher.terms_version
    )
      throw new HttpError(409, 'unavailable', 'Voucher or confirmation has expired or is unavailable.');
    if (actor.role === 'customer' && (!pin || !outlet.pin_hash || !verifyPin(pin, outlet.pin_hash)))
      throw new HttpError(403, 'invalid_pin', 'Branch approval failed.');
    const totals = settle(Number(intent.bill_poisha), Number(voucher.face_poisha), voucher.percent_bps);
    const id = randomUUID();
    const reference = `HC-${randomUUID().toUpperCase()}`;
    await db.execute(
      'INSERT INTO redemptions (id,reference,voucher_id,intent_id,outlet_id,partner_id,user_id,idempotency_key,bill_poisha,discount_poisha,due_poisha,forfeited_poisha) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [
        id,
        reference,
        voucher.id,
        intent.id,
        outlet.id,
        outlet.partner_id,
        intent.user_id,
        key,
        totals.bill,
        totals.partnerPayable,
        totals.customerPays,
        totals.forfeited,
      ],
    );
    await db.execute("UPDATE vouchers SET state='redeemed' WHERE id=?", [voucher.id]);
    await db.execute('INSERT INTO settlement_entries (id,redemption_id,payable_poisha) VALUES (?,?,?)', [
      randomUUID(),
      id,
      totals.partnerPayable,
    ]);
    const [invoice] = await rows(db, 'SELECT * FROM invoice_requests WHERE id=?', [voucher.request_id]);
    const [partner] = await rows(db, 'SELECT name FROM partners WHERE id=?', [outlet.partner_id]);
    if (voucher.source === 'manual' && invoice.invoice_number.startsWith('TEST:'))
      await db.execute('UPDATE redemptions SET invoice_policy_flag=FALSE WHERE id=?', [id]);
    if (voucher.source === 'upmind')
      await enqueue(db, `redemption:${id}`, 'upmind', {
        event: 'voucher.redeemed',
        invoiceNumber: invoice.invoice_number,
        validatedCode: signInvoice(
          invoice.invoice_number,
          invoice.signed_email,
          process.env.TEST_SIGNING_SECRET!,
        ),
        voucher: { offer: voucher.offer },
        redemption: {
          reference,
          redeemedAt: new Date().toISOString(),
          cafe: partner.name,
          branch: outlet.name,
          branchCode: outlet.code,
          currency: 'BDT',
          billAmount: (totals.bill / 100).toFixed(2),
          discountAmount: (totals.partnerPayable / 100).toFixed(2),
          customerPaid: (totals.customerPays / 100).toFixed(2),
        },
      });
    const [owner] = await rows(db, 'SELECT email FROM users WHERE id=?', [intent.user_id]);
    await enqueueMessage(db, `success:${id}`, 'email', {
      to: owner.email,
      template: 'redemption_success',
      amount: (totals.partnerPayable / 100).toFixed(2),
      url: `${process.env.APP_URL ?? 'http://127.0.0.1:3001'}/dashboard?receipt=${id}`,
    });
    await audit(db, actor.id, 'voucher.redeemed', id, { intentId });
    return {
      ...(await rows(db, 'SELECT * FROM redemptions WHERE id=?', [id]))[0],
      pos_code: posCode(voucher.pos_number),
    };
  });
}
