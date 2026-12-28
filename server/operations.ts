import { statfs, access, constants } from 'node:fs/promises';
import { readConfig } from './config.js';
import { rows, type Database } from './sql.js';

type Metrics = {
  failed: number;
  expiredLeases: number;
  oldestOverdueSeconds: number;
  failedRefunds: number;
  storageFreePercent: number;
  storageWritable: boolean;
};
export function warnings(m: Metrics) {
  const alerts: string[] = [];
  if (m.failed) alerts.push('failed_deliveries');
  if (m.expiredLeases) alerts.push('expired_leases');
  if (m.oldestOverdueSeconds >= 300) alerts.push('queue_overdue');
  if (m.failedRefunds) alerts.push('refund_sync_failed');
  if (m.storageFreePercent < 10) alerts.push('storage_low');
  if (!m.storageWritable) alerts.push('storage_unavailable');
  return alerts;
}
export async function checkOperations(db: Database) {
  const { storage } = readConfig();
  const [queue] = await rows(
    db,
    `SELECT
  COUNT(IF(state='failed',1,NULL)) AS failed,
  COUNT(IF(state='leased' AND lease_until<=UTC_TIMESTAMP(3),1,NULL)) AS expired,
  COALESCE(MAX(IF(state='pending' AND next_run<UTC_TIMESTAMP(3),TIMESTAMPDIFF(SECOND,next_run,UTC_TIMESTAMP(3)),0)),0) AS overdue,
  (SELECT COUNT(*) FROM redemptions WHERE refund_sync='failed') AS refunds
  FROM delivery_outbox WHERE state IN ('failed','pending','leased')`,
  );
  let storageFreePercent = 0,
    storageWritable = false;
  try {
    const disk = await statfs(storage);
    storageFreePercent = disk.blocks ? Math.floor((100 * disk.bavail) / disk.blocks) : 0;
    await access(storage, constants.W_OK | constants.X_OK);
    storageWritable = true;
  } catch {
    /* Report a missing or inaccessible private mount without disclosing its path. */
  }
  const metrics = {
    failed: Number(queue.failed),
    expiredLeases: Number(queue.expired),
    oldestOverdueSeconds: Number(queue.overdue),
    failedRefunds: Number(queue.refunds),
    storageFreePercent,
    storageWritable,
  };
  return { metrics, alerts: warnings(metrics) };
}
