import multer from 'multer';
import { saveEvidence } from './receipts.js';
import { unlink } from 'node:fs/promises';
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { rows, transaction, HttpError } from './sql.js';
import { audit } from './security.js';
const campaignInput = z.object({
  description: z.string().trim().max(1000).default(''),
  minimumUsdCents: z.number().int().min(1500).max(100000000).default(1500),
  percentBps: z.number().int().min(1).max(10000).nullable().default(null),
  name: z.string().trim().min(1).max(120),
  offer: z.string().trim().min(1).max(255),
  terms: z.string().trim().min(1).max(10000),
  facePoisha: z.number().int().positive().max(100000000),
  validityDays: z.number().int().min(1).max(365),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  state: z.enum(['draft', 'scheduled', 'active', 'paused', 'ended']),
  automatic: z.boolean(),
  outletIds: z.array(z.uuid()).min(1).max(500),
  revision: z.number().int().positive().optional(),
});
export async function saveCampaign(pool: Pool, actor: string, input: unknown, id?: string) {
  const value = campaignInput.parse(input);
  const starts = new Date(value.startsAt),
    ends = new Date(value.endsAt);
  if (ends <= starts) throw new HttpError(422, 'invalid_dates', 'End must follow start.');
  if (['active', 'scheduled'].includes(value.state) && ends.getTime() <= Date.now())
    throw new HttpError(422, 'invalid_dates', 'An issuing campaign must end in the future.');
  if (value.automatic && value.minimumUsdCents !== 1500)
    throw new HttpError(
      422,
      'upstream_threshold',
      'Upmind v1 can only attest to the agreed USD 15 threshold.',
    );
  const target = id ?? randomUUID();
  try {
    return await transaction(pool, async (db) => {
      let revision = 1;
      if (id) {
        const [current] = await rows(db, 'SELECT revision FROM campaigns WHERE id=? FOR UPDATE', [id]);
        if (!current) throw new HttpError(404, 'not_found', 'Campaign not found.');
        if (value.revision !== current.revision)
          throw new HttpError(409, 'revision_conflict', 'This campaign changed. Reload it before saving.');
        revision = current.revision + 1;
      }
      const outlets = [...new Set(value.outletIds)].sort();
      for (const outlet of outlets) {
        const [available] = await rows(db, 'SELECT id FROM outlets WHERE id=? AND active=TRUE', [outlet]);
        if (!available) throw new HttpError(422, 'invalid_outlet', 'Choose active participating branches.');
      }
      if (id) {
        await db.execute(
          'UPDATE campaigns SET name=?,offer=?,terms=?,terms_version=?,face_poisha=?,validity_days=?,state=?,starts_at=?,ends_at=?,auto_slot=?,revision=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
          [
            value.name,
            value.offer,
            value.terms,
            randomUUID(),
            value.facePoisha,
            value.validityDays,
            value.state,
            starts,
            ends,
            value.automatic ? 1 : null,
            revision,
            id,
          ],
        );
        await db.execute('DELETE FROM campaign_outlets WHERE campaign_id=?', [id]);
      } else
        await db.execute(
          `INSERT INTO campaigns
   (id,name,offer,terms,terms_version,face_poisha,validity_days,state,starts_at,ends_at,auto_slot,description,minimum_usd_cents,percent_bps,revision,updated_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,UTC_TIMESTAMP(3))`,
          [
            target,
            value.name,
            value.offer,
            value.terms,
            randomUUID(),
            value.facePoisha,
            value.validityDays,
            value.state,
            starts,
            ends,
            value.automatic ? 1 : null,
            value.description,
            value.minimumUsdCents,
            value.percentBps,
          ],
        );
      if (id)
        await db.execute('UPDATE campaigns SET description=?,minimum_usd_cents=?,percent_bps=? WHERE id=?', [
          value.description,
          value.minimumUsdCents,
          value.percentBps,
          target,
        ]);
      for (const outlet of outlets)
        await db.execute('INSERT INTO campaign_outlets (campaign_id,outlet_id) VALUES (?,?)', [
          target,
          outlet,
        ]);
      await audit(db, actor, id ? 'campaign.updated' : 'campaign.created', target, { revision });
      return { id: target, revision };
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY')
      throw new HttpError(
        409,
        'automatic_campaign_exists',
        'Another campaign is selected for Upmind. Turn off its automatic selection first.',
      );
    if (error instanceof HttpError) throw error;
    const code = String((error as { code?: string })?.code ?? '');
    const reason = /^ER_[A-Z_]+$/.test(code) ? code : 'DATABASE_ERROR';
    console.error('Campaign save failed', reason);
    const hint = ['ER_BAD_FIELD_ERROR', 'ER_NO_SUCH_TABLE', 'ER_NO_DEFAULT_FOR_FIELD'].includes(reason)
      ? 'Check /api/ready and run npm run migrate on the worker database.'
      : reason === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD'
        ? 'Check the database character set and campaign text.'
        : 'Check the campaign dates, values and branch list.';
    throw new HttpError(503, 'campaign_save', `Campaign could not be saved (${reason}). ${hint}`);
  }
}
export function campaignRouter(pool: Pool) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1 },
  });
  router.post('/campaigns/:id/banner', upload.single('banner'), async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      revision = z.coerce.number().int().positive().parse(req.body.revision);
    const image = await saveEvidence(req.file, 'banners');
    try {
      await transaction(pool, async (db) => {
        const [current] = await rows(db, 'SELECT revision FROM campaigns WHERE id=? FOR UPDATE', [id]);
        if (current?.revision !== revision)
          throw new HttpError(409, 'revision_conflict', 'Reload the campaign before uploading.');
        await db.execute('UPDATE campaigns SET banner_file=?,revision=revision+1 WHERE id=?', [
          image.filename,
          id,
        ]);
        await audit(db, res.locals.user.id, 'campaign.banner', id, { revision: revision + 1 });
      });
    } catch (error) {
      await unlink(image.location).catch(() => {});
      throw error;
    }
    res.json({ revision: revision + 1 });
  });
  router.get('/campaigns/:id', async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const [campaign] = await rows(pool, 'SELECT * FROM campaigns WHERE id=?', [id]);
    if (!campaign) throw new HttpError(404, 'not_found', 'Campaign not found.');
    const outlets = await rows(pool, 'SELECT outlet_id FROM campaign_outlets WHERE campaign_id=?', [id]);
    res.json({ ...campaign, outletIds: outlets.map((o) => o.outlet_id) });
  });
  router.post('/campaigns', async (req, res) =>
    res.status(201).json(await saveCampaign(pool, res.locals.user.id, req.body)),
  );
  router.post('/campaigns/:id', async (req, res) =>
    res.json(await saveCampaign(pool, res.locals.user.id, req.body, z.uuid().parse(req.params.id))),
  );
  router.post('/campaigns/:id/state', async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      state = z.enum(['draft', 'scheduled', 'active', 'paused', 'ended']).parse(req.body.state);
    await transaction(pool, async (db) => {
      const [campaign] = await rows(db, 'SELECT * FROM campaigns WHERE id=? FOR UPDATE', [id]);
      if (!campaign) throw new HttpError(404, 'not_found', 'Campaign not found.');
      if (['active', 'scheduled'].includes(state) && new Date(campaign.ends_at).getTime() <= Date.now())
        throw new HttpError(422, 'invalid_dates', 'Change the ended issue window before activating.');
      await db.execute(
        'UPDATE campaigns SET state=?,revision=revision+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
        [state, id],
      );
      await audit(db, res.locals.user.id, 'campaign.state', id, { state });
    });
    res.json({ status: state });
  });
  return router;
}
