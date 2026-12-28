import test from 'node:test';
import assert from 'node:assert/strict';
import { warnings } from '../server/operations.js';
test('Operations alerts distinguish overdue retries and storage thresholds', () => {
  const healthy = {
    failed: 0,
    expiredLeases: 0,
    oldestOverdueSeconds: 299,
    failedRefunds: 0,
    storageFreePercent: 10,
    storageWritable: true,
  };
  assert.deepEqual(warnings(healthy), []);
  assert.deepEqual(warnings({ ...healthy, oldestOverdueSeconds: 300, storageFreePercent: 9 }), [
    'queue_overdue',
    'storage_low',
  ]);
  assert.deepEqual(
    warnings({ ...healthy, failed: 1, expiredLeases: 1, failedRefunds: 1, storageWritable: false }),
    ['failed_deliveries', 'expired_leases', 'refund_sync_failed', 'storage_unavailable'],
  );
});
