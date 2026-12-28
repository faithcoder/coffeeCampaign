import { randomInt } from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { rows, HttpError } from './sql.js';

// Retry collisions against the unique code index, including archived branches.
export async function shortCode(db: PoolConnection, write: (code: string) => Promise<unknown>) {
  const occupied = new Set(
    (
      await rows(
        db,
        "SELECT CONCAT('BR-',RIGHT(code,4)) code FROM outlets WHERE code REGEXP '^(BR-)?[0-9]{4}$'",
      )
    ).map((r) => r.code),
  );
  const start = randomInt(10000);
  for (let n = 0; n < 10000; n++) {
    const code = `BR-${String((start + n) % 10000).padStart(4, '0')}`;
    if (occupied.has(code)) continue;
    try {
      await write(code);
      return code;
    } catch (e) {
      if (!(e instanceof Error && 'code' in e)) throw e;
      if (e.code !== 'ER_DUP_ENTRY') throw e;
    }
  }
  throw new HttpError(409, 'codes_full', 'All four-digit branch codes are assigned.');
}

export async function publishBranch(db: PoolConnection, id: string) {
  const campaigns = await rows(
    db,
    "SELECT id FROM campaigns WHERE state IN ('active','scheduled') AND ends_at>UTC_TIMESTAMP(3) ORDER BY id FOR UPDATE",
  );
  for (const c of campaigns) {
    const [result] = await db.execute<import('mysql2/promise').ResultSetHeader>(
      'INSERT IGNORE INTO campaign_outlets(campaign_id,outlet_id) VALUES (?,?)',
      [c.id, id],
    );
    if (result.affectedRows)
      await db.execute('UPDATE campaigns SET revision=revision+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [
        c.id,
      ]);
    await includeBranch(db, c.id, id);
  }
  return campaigns.length;
}
export async function includeBranch(db: PoolConnection, campaign: string, id: string) {
  await db.execute(
    "INSERT IGNORE INTO voucher_outlets(voucher_id,outlet_id) SELECT id,? FROM vouchers WHERE campaign_id=? AND state='available' AND expires_at>UTC_TIMESTAMP(3)",
    [id, campaign],
  );
}
