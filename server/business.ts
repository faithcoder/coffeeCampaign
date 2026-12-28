import { Router } from 'express';
import { shortCode } from './branches.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Pool } from 'mysql2/promise';
import { audit } from './security.js';
import { rows, transaction, HttpError } from './sql.js';

export function businessRouter(pool: Pool) {
  const router = Router();
  router.post('/business/:partnerId', async (req, res) => {
    const actor = res.locals.user;
    if (actor.role !== 'partner') throw new HttpError(403, 'forbidden', 'Partner access required.');
    const partnerId = z.uuid().parse(req.params.partnerId);
    const name = z.string().trim().min(1).max(120);
    const body = z
      .discriminatedUnion('action', [
        z.object({ action: z.literal('rename'), name, previous: name }).strict(),
        z.object({ action: z.literal('branch'), name, address: z.string().trim().min(3).max(500) }).strict(),
      ])
      .parse(req.body);
    await transaction(pool, async (db) => {
      const [access] = await rows(
        db,
        `SELECT m.user_id FROM memberships m JOIN outlets o ON o.id=m.outlet_id
    WHERE m.user_id=? AND o.partner_id=? AND o.archived=0 AND m.manages_business=1 LIMIT 1 LOCK IN SHARE MODE`,
        [actor.id, partnerId],
      );
      if (!access) throw new HttpError(403, 'forbidden', 'Business manager access required.');
      const [partner] = await rows(db, 'SELECT name FROM partners WHERE id=? AND archived=0 FOR UPDATE', [
        partnerId,
      ]);
      if (!partner) throw new HttpError(404, 'missing', 'Partner unavailable.');
      if (body.action === 'rename') {
        if (partner.name !== body.previous)
          throw new HttpError(409, 'stale', 'The business name changed. Reload before saving.');
        await db.execute('UPDATE partners SET name=? WHERE id=?', [body.name, partnerId]);
        await audit(db, actor.id, 'partner.renamed', partnerId, { previous: partner.name, name: body.name });
      } else {
        const id = randomUUID();
        await shortCode(db, (code) =>
          db.execute(
            'INSERT INTO outlets (id,partner_id,code,name,address,active) VALUES (?,?,?,?,?,FALSE)',
            [id, partnerId, code, body.name, body.address],
          ),
        );
        await db.execute('INSERT INTO memberships(user_id,outlet_id) VALUES (?,?)', [actor.id, id]);
        await audit(db, actor.id, 'outlet.created', id, { partnerId });
      }
    });
    res.json({ status: 'saved' });
  });
  return router;
}
