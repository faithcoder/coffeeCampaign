import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { readConfig } from './config.js';
import { rows, HttpError, transaction } from './sql.js';
import { audit, limit } from './security.js';
export async function saveEvidence(
  file: Express.Multer.File | undefined,
  folder: 'receipts' | 'proofs' | 'banners',
) {
  if (!file) throw new HttpError(422, 'invalid_image', 'Choose a JPEG, PNG or WebP image.');
  let bytes: Buffer;
  try {
    const image = sharp(file.buffer, { limitInputPixels: 25000000, animated: false });
    const info = await image.metadata();
    if (
      !['jpeg', 'png', 'webp'].includes(info.format ?? '') ||
      !info.width ||
      !info.height ||
      info.width < 100 ||
      info.height < 100
    )
      throw new Error('Unsupported image');
    bytes = await image
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch {
    throw new HttpError(
      422,
      'invalid_image',
      'Use a valid JPEG, PNG or WebP image, at least 100 × 100 pixels and at most 25 megapixels. Convert HEIC photos to JPEG first.',
    );
  }
  const receiptId = randomUUID();
  const filename = `${receiptId}.jpg`;
  const directory = path.join(readConfig().storage, folder);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const location = path.join(directory, filename);
  await writeFile(location, bytes, { flag: 'wx', mode: 0o600 });
  return { receiptId, filename, location };
}
export function receiptRouter(pool: Pool) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
  });
  async function authorize(id: string, userId: string) {
    const [record] = await rows(
      pool,
      'SELECT r.id FROM redemptions r WHERE r.id=? AND (r.user_id=? OR EXISTS(SELECT 1 FROM memberships m WHERE m.outlet_id=r.outlet_id AND m.user_id=?))',
      [id, userId, userId],
    );
    if (!record) throw new HttpError(404, 'not_found', 'Receipt not found.');
  }
  router.get('/redemptions/:id/receipt-status', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await authorize(id, res.locals.user.id);
    const [latest] = await rows(
      pool,
      'SELECT status FROM receipts WHERE redemption_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
      [id],
    );
    res.json({ status: latest?.status ?? 'missing' });
  });
  router.post('/redemptions/:id/receipts', upload.single('receipt'), async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await authorize(id, res.locals.user.id);
    await limit(pool, `upload:${res.locals.user.id}`, 20, 3600);
    const { receiptId, filename, location } = await saveEvidence(req.file, 'receipts');
    try {
      await transaction(pool, async (db) => {
        const [entry] = await rows(
          db,
          'SELECT receipt_approved FROM settlement_entries WHERE redemption_id=? FOR UPDATE',
          [id],
        );
        const [latest] = await rows(
          db,
          'SELECT status FROM receipts WHERE redemption_id=? ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',
          [id],
        );
        if (
          !entry ||
          entry.receipt_approved ||
          (latest && !['disputed', 'resubmission_required'].includes(latest.status))
        )
          throw new HttpError(
            409,
            'receipt_exists',
            'A receipt is already submitted or approved. Reopen this visit to check its status.',
          );
        await db.execute('INSERT INTO receipts (id,redemption_id,filename) VALUES (?,?,?)', [
          receiptId,
          id,
          filename,
        ]);
        await audit(db, res.locals.user.id, 'receipt.submitted', receiptId, { redemptionId: id });
      });
    } catch (error) {
      await unlink(location);
      throw error;
    }
    res.status(201).json({ id: receiptId, status: 'submitted' });
  });
  router.get('/receipts/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [receipt] = await rows(pool, 'SELECT * FROM receipts WHERE id=?', [id]);
    if (!receipt) throw new HttpError(404, 'not_found', 'Receipt not found.');
    await authorize(receipt.redemption_id, res.locals.user.id);
    res.type('image/jpeg').sendFile(path.join(readConfig().storage, 'receipts', receipt.filename));
  });
  return router;
}
