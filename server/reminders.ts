import type { Pool } from 'mysql2/promise';
import { rows, transaction } from './sql.js';
import { enqueueMessage } from './templates.js';

export async function queueReminders(pool: Pool) {
  const url = `${process.env.APP_URL ?? 'http://127.0.0.1:3001'}/dashboard`;
  return transaction(
    pool,
    async (db) => {
      const expiring = await rows(
        db,
        `SELECT v.id,u.email FROM vouchers v JOIN users u ON u.id=v.user_id
   WHERE v.state='available' AND v.expires_at>UTC_TIMESTAMP(3) AND v.expires_at<=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 24 HOUR)
   AND NOT EXISTS(SELECT 1 FROM delivery_outbox d WHERE d.delivery_key=CONCAT('expiry:',v.id))
   ORDER BY v.expires_at,v.id LIMIT 100 FOR UPDATE SKIP LOCKED`,
      );
      for (const v of expiring)
        await enqueueMessage(db, `expiry:${v.id}`, 'email', { to: v.email, template: 'voucher_expiry', url });
      const missing = await rows(
        db,
        `SELECT r.id,u.email FROM redemptions r JOIN users u ON u.id=r.user_id
   WHERE r.created_at<=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 24 HOUR)
   AND NOT EXISTS(SELECT 1 FROM receipts rc WHERE rc.redemption_id=r.id)
   AND NOT EXISTS(SELECT 1 FROM delivery_outbox d WHERE d.delivery_key=CONCAT('receipt:',r.id))
   ORDER BY r.created_at,r.id LIMIT 100 FOR UPDATE SKIP LOCKED`,
      );
      for (const r of missing)
        await enqueueMessage(db, `receipt:${r.id}`, 'email', {
          to: r.email,
          template: 'receipt_reminder',
          url: `${url}?receipt=${r.id}`,
        });
    },
    'read committed',
  );
}
