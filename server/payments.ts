import { enqueueMessage } from './templates.js';
import { Router } from 'express';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { readConfig } from './config.js';
import { saveEvidence } from './receipts.js';
import { audit, limit } from './security.js';
import { HttpError, rows, transaction } from './sql.js';

const reason = z.string().trim().min(3).max(255);
const payment = z
  .object({
    reason,
    method: z.string().trim().min(1).max(120),
    reference: z.string().trim().min(1).max(255),
    confirmed: z.literal('yes'),
    transferDate: z.iso.date(),
  })
  .strict();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5, fieldSize: 2048 },
});
const dhakaDate = (time: Date) => new Date(time.getTime() + 6 * 3600000).toISOString().slice(0, 10);

// Mounted behind the administrator and session/CSRF guards.
export function paymentRouter(pool: Pool) {
  const router = Router();
  router.get('/payouts/:id/proof', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [proof] = await rows(pool, 'SELECT filename FROM payment_proofs WHERE batch_id=?', [id]);
    if (!proof) throw new HttpError(404, 'missing_proof', 'No transfer proof is available.');
    await audit(pool, res.locals.user.id, 'payout.proof_viewed', id);
    res.type('image/jpeg').sendFile(path.join(readConfig().storage, 'proofs', proof.filename));
  });
  router.post('/payouts/:id/payment', upload.single('proof'), async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      actor = res.locals.user.id;
    const body = payment.parse(req.body);
    await limit(pool, `proof:${actor}`, 60, 3600);
    const file = await saveEvidence(req.file, 'proofs');
    try {
      await transaction(pool, async (db) => {
        const [batch] = await rows(db, 'SELECT state,created_at FROM payout_batches WHERE id=? FOR UPDATE', [
          id,
        ]);
        if (batch?.state !== 'approved')
          throw new HttpError(
            409,
            'invalid_state',
            'Only an approved batch can be paid. Check its current status.',
          );
        if (
          body.transferDate < dhakaDate(new Date(batch.created_at)) ||
          body.transferDate > dhakaDate(new Date())
        )
          throw new HttpError(422, 'invalid_date', 'Use a Bangladesh date between batch creation and today.');
        await db.execute(
          'INSERT INTO payment_proofs(batch_id,transfer_date,method,external_reference,filename,recorded_by) VALUES (?,?,?,?,?,?)',
          [id, body.transferDate, body.method, body.reference, file.filename, actor],
        );
        await db.execute(
          "UPDATE payout_batches SET state='paid',external_reference=?,method=?,paid_at=UTC_TIMESTAMP(3) WHERE id=?",
          [body.reference, body.method, id],
        );
        const recipients = await rows(
          db,
          `SELECT DISTINCT u.id,u.email FROM payout_items i
      JOIN redemptions r ON r.id=i.redemption_id JOIN memberships m ON m.outlet_id=r.outlet_id
      JOIN users u ON u.id=m.user_id AND u.role='partner' WHERE i.batch_id=?`,
          [id],
        );
        for (const recipient of recipients) {
          await enqueueMessage(db, `statement:${id}:${recipient.id}`, 'email', {
            to: recipient.email,
            template: 'payout_statement',
            url: `${process.env.APP_URL ?? 'http://127.0.0.1:3001'}/dashboard`,
          });
        }
        await audit(db, actor, 'payout.record_test_payment', id, {
          reason: body.reason,
          transferDate: body.transferDate,
        });
      });
    } catch (error) {
      // A lost commit acknowledgement must never remove evidence referenced by a committed batch.
      const [stored] = await rows(pool, 'SELECT batch_id FROM payment_proofs WHERE filename=?', [
        file.filename,
      ]);
      if (!stored) await unlink(file.location);
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY')
        throw new HttpError(
          409,
          'duplicate_transfer',
          'This method and reference were already recorded. Reconcile before retrying.',
        );
      throw error;
    }
    res.json({ status: 'recorded', mode: 'test' });
  });

  router.post('/redemptions/:id/adjustments', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const body = z
      .object({
        key: z.uuid(),
        delta: z
          .number()
          .int()
          .min(-999999999)
          .max(999999999)
          .refine((v) => v !== 0),
        reason,
      })
      .strict()
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [item] = await rows(
        db,
        `SELECT i.amount_poisha,b.state FROM payout_items i JOIN payout_batches b ON b.id=i.batch_id
    WHERE i.redemption_id=? FOR UPDATE`,
        [id],
      );
      if (item?.state !== 'paid')
        throw new HttpError(409, 'invalid_state', 'Adjustments require a paid redemption.');
      const previous = await rows(
        db,
        'SELECT id,delta_poisha FROM settlement_adjustments WHERE redemption_id=? FOR UPDATE',
        [id],
      );
      if (previous.some((row) => row.id === body.key))
        throw new HttpError(409, 'duplicate', 'Adjustment already recorded.');
      if (
        previous.reduce((sum, row) => sum + Number(row.delta_poisha), Number(item.amount_poisha)) +
          body.delta <
        0
      )
        throw new HttpError(422, 'invalid_amount', 'The adjusted total cannot be negative.');
      await db.execute(
        'INSERT INTO settlement_adjustments(id,redemption_id,delta_poisha,reason,actor_id) VALUES (?,?,?,?,?)',
        [body.key, id, body.delta, body.reason, res.locals.user.id],
      );
      await audit(db, res.locals.user.id, 'settlement.adjusted', id, body);
    });
    res.status(201).json({ status: 'recorded', mode: 'test' });
  });
  return router;
}
