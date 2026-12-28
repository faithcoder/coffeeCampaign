import type { Pool } from 'mysql2/promise';
import { rows, transaction } from './sql.js';

export function overview(pool: Pool, hours: number) {
  return transaction(pool, async (db) => {
    const until = new Date();
    const since = new Date(+until - hours * 3600000);
    const [summary] = await rows(
      db,
      `SELECT
   (SELECT COUNT(*) FROM vouchers WHERE created_at BETWEEN ? AND ?) issued,
   (SELECT COUNT(*) FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?) customers,
   COUNT(*) redeemed,COALESCE(SUM(discount_poisha),0) discount,COALESCE(SUM(bill_poisha),0) bills,
   COUNT(DISTINCT partner_id) partners FROM redemptions WHERE created_at BETWEEN ? AND ?`,
      [since, until, since, until, since, until],
    );
    const [tasks] = await rows(
      db,
      `SELECT
   (SELECT COUNT(*) FROM invoice_requests WHERE state='pending_review') requests,
   (SELECT COUNT(*) FROM receipts WHERE status='submitted') receipts,
   (SELECT COUNT(*) FROM payout_batches WHERE state='reserved') payouts,
   (SELECT COUNT(*) FROM delivery_outbox WHERE state='failed') deliveries`,
    );
    const buckets = await rows(
      db,
      `SELECT bucket, SUM(issued) issued,SUM(redeemed) redeemed,SUM(discount) discount,SUM(customers) customers FROM (
    SELECT FLOOR(TIMESTAMPDIFF(SECOND,?,created_at)/?) bucket,1 issued,0 redeemed,0 discount,0 customers FROM vouchers WHERE created_at BETWEEN ? AND ?
    UNION ALL SELECT FLOOR(TIMESTAMPDIFF(SECOND,?,created_at)/?),0,1,discount_poisha,0 FROM redemptions WHERE created_at BETWEEN ? AND ?
   UNION ALL SELECT FLOOR(TIMESTAMPDIFF(SECOND,?,created_at)/?),0,0,0,1 FROM users WHERE role='customer' AND created_at BETWEEN ? AND ?
   ) events GROUP BY bucket ORDER BY bucket`,
      [since, hours * 150, since, until, since, hours * 150, since, until, since, hours * 150, since, until],
    );
    const statuses = await rows(
      db,
      `SELECT COALESCE((SELECT status FROM receipts rc WHERE rc.redemption_id=r.id
    ORDER BY created_at DESC,id DESC LIMIT 1),'missing') receipt_status,COUNT(*) n
    FROM redemptions r WHERE r.created_at BETWEEN ? AND ? GROUP BY receipt_status`,
      [since, until],
    );
    const recent = await rows(
      db,
      `SELECT r.id,r.reference,r.created_at,r.discount_poisha,r.bill_poisha,u.name customer,p.name partner,o.name branch,
   COALESCE((SELECT status FROM receipts rc WHERE rc.redemption_id=r.id ORDER BY created_at DESC,id DESC LIMIT 1),'missing') receipt
   FROM redemptions r JOIN users u ON u.id=r.user_id JOIN partners p ON p.id=r.partner_id JOIN outlets o ON o.id=r.outlet_id
   WHERE r.created_at BETWEEN ? AND ? ORDER BY r.created_at DESC,r.id DESC LIMIT 6`,
      [since, until],
    );
    return { summary, tasks, buckets, statuses, recent, since, until };
  });
}
